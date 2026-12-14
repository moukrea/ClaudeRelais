import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import {
  client,
  checks,
  home,
  repo,
  cli,
  conversation,
  resolveScope,
  draft,
  detached,
  git,
} from './fixtures/chat.mjs';
const { watch, feed, alert, lineFor, statusLine, digestRows, followTopic, sendAlert } = await import(
  '../dist/local/alerts.js'
);
const { continueReplies } = await import('../dist/local/continuation.js');
const { Client } = await import('../dist/local/client.js');
const { saveScope } = await import('../dist/local/hooks.js');
const { leadTools } = await import('../dist/local/lead.js');
const bin = join(process.cwd(), 'bin', 'claude-relais.mjs');
const sendTo = (events) => async (title, body) => {
  events.push([title, body]);
  return true;
};
async function otherDevice(name) {
  const { code } = await client.admin('invite', { account: name });
  const res = await fetchFake(code);
  return new Client(res, client.db);
}
async function fetchFake(code) {
  const { serve } = await import('../dist/core/api.js');
  const res = await serve(
    new Request('https://store.test/api/auth/enroll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, label: 'Elsewhere' }),
    }),
    { db: client.db },
  );
  assert.equal(res.status, 200);
  return res.json();
}
async function until(fn) {
  for (let n = 0; n < 150; n++) {
    if (await fn()) return;
    await pause(40);
  }
  assert.fail('Timed out waiting for the local event');
}
test('An idle terminal sees the question and delivery. A second lead cannot duplicate or answer an alert', async (t) => {
  const dir = join(home, 'talk');
  repo(dir, 'ask');
  cli(dir, 'init', ...checks);
  const scope = await resolveScope(client, dir);
  const original = conversation(scope.projects, dir, true, scope);
  const line = join(home, 'watch-status');
  const line2 = line + '-second';
  const events = [];
  const opts = { send: sendTo(events), interval: 35 };
  const monitors = [
    watch(client, scope.projects, line, opts),
    watch(client, scope.projects, line2, opts),
  ];
  t.after(() => monitors.forEach((m) => m.close()));
  await Promise.all(monitors.map((m) => m.ready));
  original.say('Fix the value in the background.');
  const { id } = await original.api.draft({ ...draft('talk'), route: 'delegated', background: true });
  await until(() => events.length > 0 && existsSync(line) && existsSync(line2));
  assert.equal(events.length, 1);
  assert.match(events[0][0], /Question/);
  assert.match(readFileSync(line, 'utf8'), new RegExp(id));
  assert.doesNotMatch(JSON.stringify(events), /Which value|forty-two/);
  let t1 = (await client.get(id)).ticket;
  assert.equal(t1.usage.requests, 1);
  await client.change(t1, 'note', { text: 'A note cannot cause a second notification.' });
  await pause(190);
  assert.equal(events.length, 1);
  assert.equal((await client.get(id)).ticket.usage.requests, 1);
  const newcomer = conversation(scope.projects, dir, true, scope);
  saveScope(newcomer.folder, 'Tests', scope.projects, client.profile.device);
  assert.match(newcomer.say('Pending work?').toString(), new RegExp(id));
  assert.equal(newcomer.say('Anything else?').toString(), '');
  newcomer.say('1');
  await assert.rejects(newcomer.api.respond({ id, text: '1' }), /Present one/);
  newcomer.say('Show the question.');
  const p = await newcomer.api.ticket({ id });
  assert.equal(p.point.kind, 'question');
  newcomer.say('1');
  const approval = await newcomer.api.respond({ id, text: '1' });
  assert.equal(approval.point.kind, 'delivery');
  await until(() => events.some(([title]) => title.includes('Delivery')));
  assert.equal(git(dir, 'branch', '--list', 'relais/talk/integration'), '');
  newcomer.say('yes');
  await newcomer.api.respond({ id });
  await until(() => events.some(([title]) => /Delivered|Livré/.test(title)));
  await until(() => readFileSync(line, 'utf8') === '');
  assert.deepEqual(
    events.map(([title]) => title.split(' · ')[1]),
    ['Question', 'Delivery', 'Delivered'],
  );
});
test('A workspace catches up on deliveries missed since its project closed, without replaying the old backlog', async () => {
  const project = 'catchup',
    file = join(home, 'catchup.status'),
    events = [];
  const at = Date.now() - 400000;
  const item = {
    id: 'R-0000000001',
    project,
    topic: 'Remote',
    title: 'Old',
    revision: 4,
    kind: 'delivered',
    updated: at - 300000,
  };
  const rows = [item];
  const fake = {
    profile: { device: randomUUID() },
    request: async () => ({
      cursor: 'test',
      observedAt: at + rows.length * 30000,
      projects: [project],
      rows,
    }),
  };
  async function visit(space) {
    const monitor = watch(fake, [{ id: project }], file, { send: sendTo(events), space: () => space });
    await monitor.ready;
    monitor.close();
  }
  await visit();
  assert.equal(events.length, 0);
  rows.push({ ...item, id: 'R-0000000002', title: 'New', updated: at + 45000 });
  await visit('Team');
  await visit();
  assert.equal(events.length, 1);
  assert.match(events[0][1], /New/);
});
test('A reply on a second device resumes exactly once on the original worktree, without a model polling for it', async () => {
  const dir = join(home, 'remote');
  repo(dir, 'ask');
  cli(dir, 'init', ...checks);
  const scope = await resolveScope(client, dir);
  const local = conversation(scope.projects, dir, true, scope);
  local.say('Please fix the calculation.');
  const waiting = await local.api.draft({ ...draft('remote'), route: 'delegated' });
  const { id } = waiting;
  assert.equal(waiting.point.kind, 'question');
  const remote = await otherDevice('camille');
  const session = randomUUID(),
    folder = join(home, 'profiles', 'remote');
  const { topicDir } = await import('../dist/local/hooks.js');
  const f = topicDir('Remote', folder);
  const api = Object.fromEntries(
    leadTools(
      remote,
      scope.projects,
      'Remote',
      f,
      true,
      session,
      () => {
        assert.fail('Ran on the wrong device');
      },
      scope,
    ).map((t) => [t.name, t.run]),
  );
  const say = (prompt) =>
    execFileSync(bin, ['__hook', 'prompt'], {
      cwd: dir,
      env: { ...process.env, RELAIS_TOPIC: 'Remote', RELAIS_CWD: folder },
      input: JSON.stringify({ session_id: session, prompt }),
    });
  say('Show me the question.');
  await api.ticket({ id });
  say('1');
  const result = await api.respond({ id, text: '1' });
  assert.equal(result.requested, true);
  const rows = (await feed(client)).rows;
  assert.equal(rows.find((x) => x.id === id).resume, 1);
  assert.equal((await feed(remote)).rows.find((x) => x.id === id).resume, 0);
  const jobs = [];
  function start(item, _, budget, options) {
    const job = detached(item, dir, budget, options);
    jobs.push(job.done);
    return job;
  }
  await Promise.all([continueReplies(client, rows, start), continueReplies(client, rows, start)]);
  assert.equal(jobs.length, 1);
  assert.equal(await jobs[0], 0);
  const finished = (await client.get(id)).ticket;
  assert.equal(finished.state, 'approval');
  assert.equal(finished.lastAnswer, 'Choice forty-two');
  assert.equal(finished.usage.requests, 2);
  const [cost] = await client.request('/api/usage?project=remote');
  assert.equal(cost.usage.requests, 2);
  assert.equal(cost.coordination.questions, 1);
  assert.equal(cost.coordination.waiting, 0);
  assert.equal(cost.coordination.replyRuns, 1);
  assert.equal(cost.coordination.replyTokens, 506);
  assert.equal(cost.coordination.replyCacheReads, 400);
  assert.equal(cost.coordination.replyUsd, 0.02);
  const stats = await local.api.workspace({ action: 'stats', project: 'remote' });
  assert.equal(stats.rows[0].coordination.replyRequests, 1);
  assert.equal(finished.claim.device, client.profile.device);
  assert.equal(git(dir, 'show', 'main:answer.cjs'), 'module.exports = 40');
  await continueReplies(client, rows, start);
  assert.equal(jobs.length, 1);
});
test('A reply survives a saturated machine and keeps its one-use permission until a slot is free', async () => {
  const { locked, canLaunchHere } = await import('../dist/local/jobs.js');
  const dir = join(home, 'capacity');
  repo(dir, 'ask');
  cli(dir, 'init', ...checks);
  const scope = await resolveScope(client, dir);
  const { say, api } = conversation(scope.projects, dir, true, scope);
  say('Fix the value and run the checks.');
  const { id } = await api.draft({ ...draft('capacity'), route: 'delegated' });
  const slots = [1, 2, 3].map((n) => {
    const gate = Promise.withResolvers();
    const done = locked('R-000000000' + n, 'other-' + n, () => gate.promise);
    return { done, free: gate.resolve };
  });
  const launched = [];
  function start(item, _, budget, options) {
    const job = detached(item, dir, budget, options);
    launched.push(job.done);
    return job;
  }
  try {
    assert.equal(canLaunchHere(id), false);
    say('1');
    const reply = await api.respond({ id, text: '1' });
    assert.equal(reply.requested, true);
    const rows = (await feed(client, '', 2000, { projects: ['capacity'] })).rows;
    await continueReplies(client, rows, start);
    assert.equal(launched.length, 0);
    assert.equal((await client.get(id)).ticket.usage.requests, 1);
    slots[0].free();
    await slots[0].done;
    await Promise.all([continueReplies(client, rows, start), continueReplies(client, rows, start)]);
    assert.equal(launched.length, 1);
    assert.equal(canLaunchHere('R-AAAA000000'), false);
    assert.equal(await launched[0], 0);
    assert.equal((await client.get(id)).ticket.state, 'approval');
    assert.equal(canLaunchHere('R-AAAA000000'), true);
  } finally {
    for (const slot of slots) slot.free();
    await Promise.allSettled([...slots.map((slot) => slot.done), ...launched]);
  }
});

test('Revocation, roles and workspace scope remove stale signals. No hidden project moves a private cursor', async () => {
  const pub = join(home, 'news'),
    priv = join(home, 'elsewhere');
  for (const d of [pub, priv]) {
    repo(d);
    cli(d, 'init', ...checks);
  }
  const bob = await otherDevice('alex');
  await client.admin('grant', { account: 'alex', project: 'news', role: 'member' });
  const before = await feed(bob);
  await client.create({ ...draft('elsewhere'), origin: 'secret', title: 'Private work' });
  assert.deepEqual(await feed(bob, before.cursor), { cursor: before.cursor });
  const input = { ...draft('news'), origin: 'official', assignee: 'alex' };
  let t = await client.create(input);
  t = await bob.change(t, 'claim', { session: randomUUID() });
  t = await bob.change(t, 'ask', { text: 'Unresolved?', choices: ['A', 'B'], recommendation: 'B' });
  const active = await feed(bob);
  assert.equal(active.rows[0].id, t.id);
  assert.equal((await feed(bob, '', 2000, { projects: ['news'], space: 'other' })).rows.length, 0);
  await client.admin('grant', { account: 'alex', project: 'news', role: 'reader' });
  assert.deepEqual((await feed(bob, active.cursor)).rows, []);
  await client.admin('revoke', { account: 'alex', project: 'news' });
  const lost = await feed(bob);
  assert.deepEqual(lost.rows, []);
  assert.doesNotMatch(JSON.stringify(lost), /news|Private work/);
});
test('A direct chat answer saves the choice but cannot spend a newly increased budget', async () => {
  const dir = join(home, 'guarded');
  repo(dir, 'ask');
  cli(dir, 'init', ...checks, '--budget', '0.50');
  const scope = await resolveScope(client, dir);
  const { say, api } = conversation(scope.projects, dir, true, scope);
  say('Fix the value and run the checks.');
  const { id, point } = await api.draft({ ...draft('guarded'), route: 'delegated' });
  assert.equal(point.kind, 'question');
  cli(dir, 'init', ...checks, '--budget', '1.00');
  say('2');
  const result = await api.respond({ id, text: '2' });
  assert.equal(result.requested, false);
  const { ticket } = await client.get(id);
  assert.equal(ticket.state, 'paused');
  assert.equal(ticket.lastAnswer, point.choices[1]);
  assert.equal(ticket.usage.requests, 1);
});
test('The digest only carries subscribed topics once, coalesces revisions and fits a hard context budget', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    id: 'R-' + String(i).padStart(10, '0'),
    project: 'shop',
    topic: 'Design',
    title: 'abc\n'.repeat(65),
    revision: i,
    kind: 'question',
    updated: Date.now(),
  }));
  const folder = join(home, 'personal'),
    scope = { topic: 'Other', projects: ['shop'] };
  assert.equal(digestRows('bound', folder, scope, rows), '');
  followTopic(folder, 'Design');
  const report = digestRows('bound', folder, scope, rows);
  assert.equal(report.split('\n').length, 10);
  assert.ok(report.length <= 1250);
  assert.equal(digestRows('bound', folder, scope, rows).split('\n').length, 10);
  assert.equal(digestRows('bound', folder, scope, rows), '');
  assert.ok(lineFor(rows).includes('20'));
  const events = [];
  await alert('demo', [rows[0]], async () => false);
  await alert('demo', [rows[0]], sendTo(events));
  await alert('demo', [rows[0]], sendTo(events));
  assert.equal(events.length, 1);
});
test('Simultaneous questions keep their own subjects. Only a failed alert retries on an unchanged store', async (t) => {
  const rows = Array.from({ length: 8 }, (_, i) => ({
    id: 'R-' + String(i).padStart(10, '0'),
    project: i % 2 ? 'shop' : 'api',
    topic: 'Subject ' + i,
    title: 'Review ' + i,
    kind: 'question',
    revision: 1,
    updated: Date.now(),
  }));
  const cursor = 'same';
  const events = [],
    sent = [];
  const readonly = {
    profile: { device: randomUUID() },
    async request(path) {
      return new URL(path, 'https://store.test').searchParams.get('cursor') === cursor
        ? { cursor }
        : { rows, cursor };
    },
  };
  const file = join(home, 'multiple.status');
  const monitor = watch(readonly, [{ id: 'api' }, { id: 'shop' }], file, {
    interval: 30,
    send: async (title, body) => {
      events.push(title);
      if (events.length === 2) throw Error('Temporary notification failure');
      sent.push([title, body]);
      return true;
    },
  });
  t.after(() => monitor.close());
  await monitor.ready;
  assert.equal(events.length, 5);
  assert.match(readFileSync(file, 'utf8'), /Inbox 8/);
  await until(() => sent.length >= rows.length);
  await pause(120);
  assert.equal(events.length, rows.length + 1);
  for (const row of rows)
    assert.deepEqual(
      sent.filter(([title]) => title.endsWith(row.id)).map(([, body]) => body),
      [[row.project, row.topic, row.title].join(' · ')],
    );
  const ready = lineFor([{ ...rows[0], kind: 'ready' }]);
  assert.doesNotMatch(ready, /Inbox 0/);
  assert.match(ready, /Dependencies delivered/);
});
test('A pending retry disappears with its access before the next notification', async (t) => {
  let polls = 0,
    attempts = 0;
  const store = {
    profile: { device: randomUUID() },
    async request() {
      if (++polls === 1)
        return {
          cursor: 'first',
          rows: [
            {
              id: 'R-0123456789',
              project: 'api',
              topic: 'Only',
              title: 'Blocked',
              revision: 1,
              kind: 'question',
            },
          ],
        };
      return polls === 2 ? { cursor: 'revoked', rows: [] } : { cursor: 'revoked' };
    },
  };
  const file = join(home, 'revoked.status');
  const monitor = watch(store, [{ id: 'api' }], file, {
    interval: 20,
    send: async () => {
      attempts++;
      return false;
    },
  });
  t.after(() => monitor.close());
  await monitor.ready;
  await until(() => polls >= 6);
  assert.equal(attempts, 1);
  assert.equal(readFileSync(file, 'utf8'), '');
});
test('The previous status provider still receives stdin and a notification cannot inject terminal control sequences or commands', async (t) => {
  const config = process.env.CLAUDE_CONFIG_DIR;
  mkdirSync(config, { recursive: true });
  const original = { statusLine: { type: 'command', command: 'cat', refreshInterval: 1, padding: 2 } };
  writeFileSync(join(config, 'settings.json'), JSON.stringify(original));
  const p = join(home, "status' line");
  writeFileSync(p, 'Inbox 2');
  const { command, refreshInterval, padding } = statusLine(p);
  assert.equal(refreshInterval, 1);
  assert.equal(padding, 2);
  assert.equal(
    execFileSync('/bin/sh', ['-c', command], { input: 'Existing status\n', encoding: 'utf8' }),
    'Existing status\nInbox 2',
  );
  const old = process.env.PATH;
  t.after(() => {
    process.env.PATH = old;
    delete process.env.RELAIS_NOTIFY;
  });
  const program = join(home, 'notify-send');
  writeFileSync(program, '#!/bin/sh\nprintf "%s\\n" "$@" > "$RELAIS_HOME/notify"\n', { mode: 0o700 });
  process.env.PATH = home + ':' + old;
  process.env.RELAIS_NOTIFY = 'desktop';
  const item = {
    id: 'R-0123456789',
    topic: 'General',
    project: 'example',
    title: '--icon="x" <tag> ; \u001b]9;danger\u0007 $(exit 2)',
    revision: 1,
    kind: 'plan',
  };
  await alert('from-terminal', [item], sendAlert);
  const args = readFileSync(join(process.env.RELAIS_HOME, 'notify'), 'utf8');
  assert.match(args, /Claude Relais · Plan/);
  assert.match(args, /\n--\n/);
  assert.doesNotMatch(args, /[\x07\x1b<>;]/);
});

test('Topic delivery stays private to the subscribing session and an exact cross-chat reply cannot select a different ticket', async () => {
  const base = join(home, 'together');
  for (const name of ['front', 'back']) repo(join(base, name));
  cli(base, 'init', '--discover', '--apply', '--space', 'Shared replies', ...checks);
  const scope = await resolveScope(client, base);
  const left = conversation(scope.projects, base, true, scope),
    right = conversation(scope.projects, base, true, scope);
  saveScope(left.folder, 'Tests', scope.projects, client.profile.device, scope.space);
  const ask = async (project, topic) => {
    let t = await client.create({ ...draft(project), origin: 'test', topic });
    t = await client.change(t, 'claim', { session: randomUUID() });
    return client.change(t, 'ask', {
      text: 'Which output?',
      choices: ['CSV', 'JSON'],
      recommendation: 'CSV',
      audience: 'holder',
    });
  };
  const t = await ask('front', 'Exports'),
    other = await ask('back', 'Formats');
  left.say('Follow Exports');
  await left.api.workspace({ action: 'follow', topic: 'Exports' });
  assert.match(left.say('Updates?').toString(), new RegExp(t.id));
  assert.equal(right.say('Updates?').toString(), '');
  right.say('Réponds 2 à la question sur les exports.');
  await assert.rejects(right.api.respond({ id: other.id }), /exact title/);
  const reply = await right.api.respond({ id: t.id });
  assert.equal(reply.answer, 'JSON');
  assert.equal((await client.get(t.id)).ticket.attempts, 1);
  assert.equal((await client.get(other.id)).ticket.state, 'waiting');
  const second = await ask('front', 'Formats');
  right.say('Reply 1 to the question about Formats');
  await assert.rejects(right.api.respond({ id: other.id }), /ambiguous/);
  right.say('Reply 1 to ' + second.id);
  assert.equal((await right.api.respond({ id: second.id })).answer, 'CSV');
  assert.equal((await client.get(other.id)).ticket.usage.requests, 0);
});
test('Technical issues go to the holder. Product decisions go to a manager without conferring a right to spend the holder’s quota', async () => {
  const path = join(home, 'roles');
  repo(path);
  cli(path, 'init', ...checks);
  const member = await otherDevice('sam');
  await client.admin('grant', { account: 'sam', project: 'roles', role: 'member' });
  let ticket = await member.create({ ...draft('roles'), origin: 'qa' });
  ticket = await member.change(ticket, 'claim', { session: randomUUID() });
  const question = { text: 'Which option?', choices: ['one', 'two'], recommendation: 'one' };
  ticket = await member.change(ticket, 'ask', { ...question, audience: 'holder' });
  assert(!(await feed(client)).rows.some((s) => s.id === ticket.id));
  await assert.rejects(client.change(ticket, 'answer', { text: 'one' }));
  ticket = await member.change(ticket, 'answer', { text: 'one' });
  ticket = await member.change(ticket, 'resume', { session: randomUUID() });
  ticket = await member.change(ticket, 'ask', { ...question, audience: 'manager' });
  assert(!(await feed(member)).rows.some((s) => s.id === ticket.id));
  assert((await feed(client)).rows.some((s) => s.id === ticket.id));
  await assert.rejects(member.change(ticket, 'answer', { text: 'two' }));
  ticket = await client.change(ticket, 'answer', { text: 'two', resume: true });
  assert(!ticket.resumeRequested);
  const held = (await feed(member)).rows.find((s) => s.id === ticket.id);
  assert.equal(held.kind, 'answered');
  assert.equal(held.resume, 0);
});
test('Terminal inbox answers only the displayed question and a bare number cannot approve a delivery', async () => {
  const { inbox } = await import('../dist/app/inbox.js');
  const { Options } = await import('../dist/app/options.js');
  const path = join(home, 'prompt');
  repo(path);
  cli(path, 'init', ...checks);
  const opts = new Options([]);
  let t = await client.create({ ...draft('prompt'), origin: 'qa' });
  t = await client.change(t, 'claim', { session: randomUUID() });
  t = await client.change(t, 'ask', {
    text: 'Choose',
    choices: ['CSV', 'JSON'],
    recommendation: 'JSON',
  });
  const page = await client.list({ project: 'prompt', inbox: 1 });
  await assert.rejects(
    inbox(client, opts, page, async () => '4'),
    /displayed/,
  );
  await inbox(client, opts, page, async () => '2');
  const after = (await client.get(t.id)).ticket;
  assert.equal(after.lastAnswer, 'JSON');
  assert.equal(after.state, 'paused');
  assert.equal(after.usage.requests, 0);
  await assert.rejects(
    inbox(client, opts, page, async () => '1'),
    /changed/,
  );
});
