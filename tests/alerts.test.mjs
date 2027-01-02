import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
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
  call,
  serve,
  Client,
  bin,
  leadTools,
  topicDir,
  root,
  saveScope,
  git,
} from './fixtures/chat.mjs';
import { connectDesk, until as wait } from './fixtures/native.mjs';
import { terminal as spawnTerminal } from './fixtures/pty.mjs';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer } from 'ws';
const until = (fn) => wait(fn, 'a local event', 18000);
async function otherDevice(name) {
  const { code } = await client.admin('invite', { account: name });
  const p = await client.request('/api/auth/enroll', { code, label: 'Elsewhere' });
  return new Client(p, client.url);
}
const feed = async (c, cursor = '', _limit = 1000, scope) =>
  call('feed', { profile: c.profile, cursor, scope });
const lineFor = (rows) => call('line', { rows });
const statusLine = (folder) => call('status', { folder });
const digestRows = (session, folder, scope, rows) => call('digest', { session, folder, scope, rows });
const followTopic = (folder, topic) => call('follow', { folder, topic, session: 'bound' });
const notify = (op, b) => call(op, b, home, { RELAIS_NOTIFY: 'terminal' });
const retry = (rows, failAt = 0) => notify('alert', { rows, sent: true, failAt });
// The second one may only be told when to look again, in case the first one ends
// without a word.
const race = async (rows) => {
  const results = await Promise.all([serve('resume', { rows }), serve('resume', { rows })]);
  return results.flatMap((r) => r.value).filter((job) => !job.at);
};
test('An idle terminal sees the question and delivery. A second lead cannot duplicate or answer an alert', async (t) => {
  const dir = join(home, 'talk');
  repo(dir, 'ask');
  cli(dir, 'init', ...checks);
  const scope = await resolveScope(client, dir);
  const original = conversation(scope.projects, dir, true, scope);
  const env = { ...process.env, RELAIS_NOTIFY: 'terminal' };
  const a = await connectDesk(t, dir, env, client.profile, ['talk']);
  const b = await connectDesk(t, dir, env, client.profile, ['talk']);
  const events = () => [...a.events, ...b.events];
  original.say('Fix the value in the background.');
  const { id } = await original.api.draft({ ...draft('talk'), route: 'delegated', background: true });
  await until(() => events().length && a.line.includes(id) && b.line.includes(id));
  assert.equal(events().length, 1);
  assert.match(events()[0][0], /Question/);
  assert.match(a.line, new RegExp(id));
  assert.doesNotMatch(JSON.stringify(events()), /Which value|forty-two/);
  let t1 = (await client.get(id)).ticket;
  assert.equal(t1.usage.requests, 1);
  await client.change(t1, 'note', { text: 'A note cannot cause a second notification.' });
  await pause(190);
  assert.equal(events().length, 1);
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
  await until(() => events().some(([title]) => title.includes('Delivery')));
  assert.equal(git(dir, 'branch', '--list', 'relais/talk/integration'), '');
  newcomer.say('yes');
  await newcomer.api.respond({ id });
  await until(() => events().some(([title]) => /Delivered|Livré/.test(title)));
  await until(() => a.line === '' && b.line === '');
  assert.deepEqual(
    events().map(([title]) => title.split(' · ')[1]),
    ['Question', 'Delivery', 'Delivered'],
  );
});
test('What nobody took up again comes back to the person once its time has passed', async (t) => {
  const dir = join(home, 'left');
  repo(dir);
  cli(dir, 'init', ...checks);
  const { id } = cli(dir, 'ticket', 'Expected result', '--criteria', 'Return 42');
  cli(dir, 'go', id, '--manual');
  cli(dir, 'stop', id);
  assert.equal(cli(dir, 'launch', id).resumeRequested, true);
  // That time is a day. It ends here while the companion runs, and nothing is
  // written in the store.
  const at = Date.now() + 5000;
  const db = new DatabaseSync(join(root(), 'store.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  const sooner = "UPDATE tickets SET rev=rev+1,data=json_set(data,'$.point.until',?) WHERE id=?";
  assert.equal(db.prepare(sooner).run(BigInt(at), id).changes, 1);
  db.close();
  const env = { ...process.env, RELAIS_NOTIFY: 'terminal' };
  const desk = await connectDesk(t, dir, env, client.profile, ['left']);
  await pause(500);
  assert.deepEqual([desk.line, desk.events, Date.now() < at], ['', [], true]);
  await until(() => desk.events.length);
  assert.ok(Date.now() >= at);
  assert.match(desk.line, new RegExp(id));
  await pause(500);
  assert.equal(desk.events.length, 1);
});
test('A workspace catches up on deliveries missed since its project closed, without replaying the old backlog', async () => {
  const at = Date.now() - 400000;
  const last = (stamp) => notify('since', { projects: ['catchup'], at: stamp }).catchup;
  assert.equal(last(at), at);
  const old = at - 300000;
  assert.ok(old < last(at + 30000));
  const resumed = last(at + 100000);
  assert.equal(resumed, at);
  const row = {
    id: 'R-0000000002',
    project: 'catchup',
    topic: 'Remote',
    title: 'New',
    revision: 4,
    kind: 'delivered',
    updated: at + 45000,
  };
  assert.ok(row.updated >= resumed);
  assert.match(retry([row])[0][1], /New/);
  assert.equal(retry([row]).length, 0);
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
  // A general pause keeps the permission: the answer is recorded, nothing resumes until it is lifted.
  await client.admin('pause');
  assert.deepEqual(call('resume', { rows }), []);
  assert.equal((await client.get(id)).ticket.state, 'paused');
  await client.admin('pause', { on: false });
  const jobs = await race(rows);
  assert.equal(jobs.length, 1);
  await until(async () => (await client.get(id)).ticket.state === 'approval');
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
  assert.deepEqual(call('resume', { rows }), []);
});
test('An approval given away from the machine is delivered by its companion, before or after it starts', async (t) => {
  const env = { ...process.env, RELAIS_NOTIFY: 'terminal' };
  const elsewhere = await otherDevice('camille');
  const ready = async (name) => {
    const dir = join(home, name);
    repo(dir);
    cli(dir, 'init', ...checks);
    const scope = await resolveScope(client, dir);
    const { say, api } = conversation(scope.projects, dir, true, scope);
    say('Fix the value.');
    const made = await api.draft({ ...draft(name), route: 'delegated' });
    assert.equal(made.point.kind, 'delivery');
    return { dir, name, id: made.id };
  };
  const approve = async (id) => {
    const { ticket } = await elsewhere.get(id);
    await elsewhere.change(ticket, 'approve', { sha: ticket.evidence.sha });
    const approved = (await client.get(id)).ticket;
    assert.equal(approved.state, 'landing');
    assert.equal(approved.claim.device, client.profile.device);
    return approved;
  };
  const branch = ({ dir, name }) => git(dir, 'branch', '--list', 'relais/' + name + '/integration');
  const delivered = async (w) => {
    await until(async () => (await client.get(w.id)).ticket.state === 'delivered');
    assert.equal(
      git(w.dir, 'show', 'relais/' + w.name + '/integration:answer.cjs'),
      'module.exports = 42',
    );
  };
  // Nobody is at the machine: the approval waits there.
  const late = await ready('late');
  await approve(late.id);
  await pause(300);
  assert.equal((await client.get(late.id)).ticket.state, 'landing');
  assert.equal(branch(late), '');
  await connectDesk(t, late.dir, env, client.profile, ['late']);
  await delivered(late);
  // The companion is running: the approval is delivered as it arrives.
  const live = await ready('live');
  const desk = await connectDesk(t, live.dir, env, client.profile, ['live']);
  await until(() => desk.line.includes(live.id));
  await approve(live.id);
  await delivered(live);
  // A lead without delegation leaves an approved delivery alone.
  const kept = await ready('kept');
  await connectDesk(t, kept.dir, env, client.profile, ['kept'], { delegate: false });
  await approve(kept.id);
  await pause(600);
  assert.equal((await client.get(kept.id)).ticket.state, 'landing');
  assert.equal(branch(kept), '');
});
test('An approval the companion is already delivering waits for that delivery', async (t) => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = join(home, 'twice');
  repo(dir);
  cli(dir, 'init', ...checks);
  const scope = await resolveScope(client, dir);
  const { say, api } = conversation(scope.projects, dir, true, scope);
  say('Fix the value.');
  const { id, point } = await api.draft({ ...draft('twice'), route: 'delegated' });
  assert.equal(point.kind, 'delivery');
  // The companion's own process: it has taken the delivery and is slow to start.
  const go = join(dir, '..', 'twice.go');
  const companion = spawn(
    '/bin/sh',
    ['-c', 'while [ ! -e "$1" ]; do sleep 0.05; done; exec "$2" land "$3"', 'sh', go, bin, id],
    { cwd: dir, env: process.env, stdio: 'ignore' },
  );
  t.after(() => companion.kill());
  const ended = once(companion, 'exit');
  const db = new DatabaseSync(join(process.env.RELAIS_HOME, 'runtime.sqlite'));
  db.prepare('INSERT INTO starting(path,pid) VALUES(?,?)').run(
    join(root(), 'jobs', id, 'running.json'),
    companion.pid,
  );
  db.close();
  say('yes');
  const answer = api.respond({ id });
  answer.catch(() => {});
  await until(async () => (await client.get(id)).ticket.state === 'landing');
  await pause(400);
  writeFileSync(go, '');
  assert.equal((await answer).state, 'delivered');
  assert.deepEqual(await ended, [0, null]);
  assert.equal(git(dir, 'show', 'relais/twice/integration:answer.cjs'), 'module.exports = 42');
});
test('A reply survives a saturated machine and keeps its one-use permission until a slot is free', async () => {
  const canLaunchHere = (id) => call('canLaunch', { id });
  const dir = join(home, 'capacity');
  repo(dir, 'ask');
  cli(dir, 'init', ...checks);
  const scope = await resolveScope(client, dir);
  const { say, api } = conversation(scope.projects, dir, true, scope);
  say('Fix the value and run the checks.');
  const { id } = await api.draft({ ...draft('capacity'), route: 'delegated' });
  const slots = await Promise.all([1, 2, 3].map((n) => serve('slot', { id: 'R-000000000' + n })));
  try {
    assert.equal(canLaunchHere(id), false);
    say('1');
    const reply = await api.respond({ id, text: '1' });
    assert.equal(reply.requested, true);
    const rows = (await feed(client, '', 2000, { projects: ['capacity'] })).rows;
    assert.deepEqual(call('resume', { rows }), []);
    assert.equal((await client.get(id)).ticket.usage.requests, 1);
    await slots[0].close();
    const launched = await race(rows);
    assert.equal(launched.length, 1);
    assert.equal(canLaunchHere('R-AAAA000000'), false);
    await until(
      async () => (await client.get(id)).ticket.state === 'approval' && canLaunchHere('R-AAAA000000'),
    );
  } finally {
    await Promise.all(slots.map((s) => s.close()));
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
  assert.equal(retry([rows[0]], 1).length, 1);
  assert.equal(retry([rows[0]]).length, 1);
  assert.equal(retry([rows[0]]).length, 0);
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
  assert.match(lineFor(rows), /Inbox 8/);
  const first = retry(rows, 2),
    second = retry(rows);
  assert.equal(first.length, 5);
  assert.equal(first.length + second.length, rows.length + 1);
  assert.equal(retry(rows).length, 0);
  const sent = [...first.filter((_, i) => i !== 1), ...second];
  for (const row of rows)
    assert.deepEqual(
      sent.filter(([title]) => title.endsWith(row.id)).map(([, body]) => body),
      [[row.project, row.topic, row.title].join(' · ')],
    );
  const ready = lineFor([{ ...rows[0], kind: 'ready' }]);
  assert.doesNotMatch(ready, /Inbox 0/);
  assert.match(ready, /Dependencies delivered/);
});
test('Revocation removes the question from an idle remote terminal without repeated reads', async (t) => {
  let reads = 0,
    revoked = false;
  const row = {
    id: 'R-0123456789',
    project: 'api',
    topic: 'Only',
    title: 'Blocked',
    revision: 1,
    kind: 'question',
    question: { text: 'What?', choices: ['A', 'B'] },
  };
  const server = createServer((req, res) => {
    assert.equal(req.headers.authorization, 'Bearer ' + '1'.repeat(64));
    const me = req.url === '/api/me';
    const result = me
      ? { projects: revoked ? [] : [{ id: 'api', role: 'member' }] }
      : { cursor: 'first', rows: [row] };
    reads++;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(result));
  });
  const wss = new WebSocketServer({ server, path: '/api/live' });
  let ws;
  wss.on('connection', (socket, req) => {
    assert.equal(req.headers.authorization, 'Bearer ' + '1'.repeat(64));
    ws = socket;
    ws.send('ready');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    ws?.terminate();
    wss.close();
    server.close();
    server.closeAllConnections();
  });
  const profile = {
    token: '1'.repeat(64),
    device: 'synthetic',
    url: 'http://127.0.0.1:' + server.address().port,
  };
  const root = join(process.env.RELAIS_HOME, 'profiles', 'listener');
  mkdirSync(root);
  writeFileSync(join(root, 'profile.json'), JSON.stringify(profile));
  const monitor = await connectDesk(
    t,
    home,
    { ...process.env, RELAIS_PROFILE: 'listener', RELAIS_NOTIFY: 'terminal' },
    profile,
    ['api'],
  );
  await until(() => ws && monitor.line.includes('What?') && monitor.events.length);
  await pause(150);
  const initial = reads;
  await pause(2200);
  assert.equal(reads, initial);
  revoked = true;
  ws.send('change');
  await until(() => monitor.line === '');
  const final = reads;
  await pause(2200);
  assert.equal(reads, final);
  assert.equal(monitor.events.length, 1);
  ws.close(4001);
  await monitor.done;
  assert.equal(monitor.messages.at(-1).type, 'revoked');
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
  call('notify', { rows: [item] }, home, { RELAIS_NOTIFY: 'desktop', PATH: process.env.PATH });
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
  const ask = async (project, topic, choices = ['CSV', 'JSON']) => {
    let t = await client.create({ ...draft(project), origin: 'test', topic });
    t = await client.change(t, 'claim', { session: randomUUID() });
    return client.change(t, 'ask', {
      text: 'Which output?',
      choices,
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
  // A question may have up to six options.
  const third = await ask('front', 'Colours', ['Red', 'Blue', 'Green', 'Pink', 'Black', 'White']);
  right.say('Reply 6 to ' + third.id);
  assert.equal((await right.api.respond({ id: third.id })).answer, 'White');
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
  const path = join(home, 'prompt');
  repo(path);
  cli(path, 'init', ...checks);
  let t = await client.create({ ...draft('prompt'), origin: 'qa' });
  t = await client.change(t, 'claim', { session: randomUUID() });
  t = await client.change(t, 'ask', {
    text: 'Choose',
    choices: ['CSV', 'JSON'],
    recommendation: 'JSON',
  });
  async function terminal() {
    const child = spawnTerminal('exec "$RELAIS_TEST_CLI" inbox', {
      cwd: path,
      env: process.env,
    });
    const done = once(child, 'close');
    let text = '';
    child.stdout.on('data', (d) => (text += String(d)));
    await until(() => text.includes('Answer to resume'));
    return async (choice) => {
      child.stdin.write(choice + '\n');
      const [code] = await done;
      return { code, text };
    };
  }
  const invalid = await (await terminal())('4');
  assert.equal(invalid.code, 1);
  assert.match(invalid.text, /displayed/);
  const stale = await terminal();
  const valid = await (await terminal())('2');
  assert.equal(valid.code, 0, valid.text);
  const after = (await client.get(t.id)).ticket;
  assert.equal(after.lastAnswer, 'JSON');
  assert.equal(after.state, 'paused');
  assert.equal(after.usage.requests, 0);
  const refused = await stale('1');
  assert.equal(refused.code, 1);
  assert.match(refused.text, /changed/i);
});
