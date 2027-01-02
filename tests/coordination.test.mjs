import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  rmdirSync,
  symlinkSync,
  existsSync,
} from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import {
  client,
  checks,
  home,
  repo,
  cli,
  conversation,
  resolveScope,
  draft,
  git,
  call,
  serve,
  root,
  Client,
} from './fixtures/chat.mjs';
import { measure } from '../scripts/measure-coordination.mjs';
import { suite } from './fixtures/bridge.mjs';
const other = suite('destination');
const feed = async (c, cursor = '', _timeout = 0, scope) =>
  call('feed', { profile: c.profile, cursor, scope });
const hasJointCheck = (text) => call('joint', { text });
async function snapshots(peers, fn) {
  const { value, close } = await serve('snapshot', { peers });
  try {
    await fn(value);
  } finally {
    await close();
  }
}
const regression = `if [ -n "\${RELAIS_PROJECTS:-}" ]; then cmp "$RELAIS_PROJECTS/api/answer.cjs" answer.cjs; else node --check answer.cjs; fi`;
const setup = async (name, projects, command = regression) => {
  const path = join(home, name);
  for (const p of projects) repo(join(path, p), p === 'dependent' ? 'dependent' : 'normal');
  const args = [...checks];
  args[args.indexOf('--regression') + 1] = command;
  cli(path, 'init', '--discover', '--apply', '--space', name, '--budget', '0.50', ...args);
  const scope = await resolveScope(client, path);
  return { ...conversation(scope.projects, path, true, scope), scope, path };
};
const task = (project) => ({
  project,
  title: 'Fix ' + project,
  scope: ['answer.cjs'],
  criteria: 'The value is 42',
});
const job = (id, file) => readFileSync(join(root(), 'jobs', id, file), 'utf8');
async function settled(id) {
  for (let n = 0; n < 200; n++) {
    const t = (await client.get(id)).ticket;
    if (t.point || t.state === 'delivered') return t;
    await pause(40);
  }
  assert.fail('Job did not reach a decision · ' + job(id, 'launcher.log'));
}
test('Workspace chat shares a scoped card, sequences isolated jobs after approval and checks the exact two commits', async () => {
  const { say, send, api, path } = await setup('Shared work', ['api', 'app']);
  const card = {
    action: 'publish',
    provider: 'api',
    consumer: 'app',
    contract: 'Returns a number, never a string.',
    requests: true,
  };
  say('Publish the interface for the app.');
  assert.equal((await api.coordinate(card)).preview.requests, true);
  await assert.rejects(api.coordinate({ action: 'confirm' }));
  // Thanks leave it waiting for a yes.
  assert.match(await send('Merci !'), /Not clear enough for a yes.*No tool needed/);
  await assert.rejects(api.coordinate({ action: 'confirm' }), /Not clear enough for a yes/);
  say('Show me first.');
  await api.coordinate(card);
  say('No');
  await assert.rejects(api.coordinate({ action: 'confirm' }), /did not accept what was proposed/);
  // The verb of a sharing says yes to it.
  const { provider, consumer } = card;
  const shared = async () =>
    (await api.coordinate({ action: 'interfaces', consumer, provider }))[0]?.contract;
  const publish = async () => {
    say('Share it.');
    await api.coordinate(card);
    say('Oui, publie');
    await api.coordinate({ action: 'confirm' });
    assert.equal(await shared(), card.contract);
  };
  await publish();
  say('Withdraw it.');
  await api.coordinate({ action: 'withdraw', provider, consumer });
  say('Oui, retire-la');
  await api.coordinate({ action: 'confirm' });
  assert.ok(!(await shared()));
  await publish();
  const propose = () => {
    say('Fix both projects and run the jobs together.');
    return api.coordinate({
      action: 'plan',
      topic: 'Calculation',
      design: 'Use a common numeric value.',
      tasks: [task('api'), { ...task('app'), uses: ['api'] }],
      start: true,
    });
  };
  await propose();
  // One of the two jobs is not what was proposed.
  say('Oui, lance ce ticket');
  await assert.rejects(api.coordinate({ action: 'confirm' }), /is for 1, not for the 2 proposed/);
  const proposal = await propose();
  assert.equal(proposal.preview.totalLimit, 1);
  assert.equal((await client.list({ topic: 'Calculation' })).total, 0);
  say('Oui, lance les deux');
  const result = await api.coordinate({ action: 'confirm' });
  await assert.rejects(api.coordinate({ action: 'confirm' }));
  const [a, b] = result.steps;
  assert.equal(result.result.point?.kind, 'delivery', JSON.stringify(result.result));
  assert.equal((await client.get(b.id)).ticket.attempts, 0);
  assert.match(await api.status({ workspacePlan: result.workspacePlan }), /Calculation/);
  const upstream = (await client.get(a.id)).ticket;
  assert.equal(upstream.usage.requests, 1);
  say('oui');
  const report = await api.respond({ id: a.id });
  assert.equal(report.state, 'delivered');
  assert.equal(report.next.id, b.id);
  const ready = (await feed(client)).rows;
  assert.deepEqual(call('resume', { rows: ready }), [], 'Permission already used');
  const check = await settled(b.id);
  assert.equal(check.point.kind, 'delivery', job(b.id, 'launcher.log'));
  assert.equal(check.attempts, 1);
  assert.deepEqual(check.evidence.peers, [{ project: 'api', sha: upstream.evidence.sha }]);
  assert.match(job(b.id, 'dossier.txt'), /Returns a number, never a string/);
  assert.doesNotMatch(job(a.id, 'dossier.txt'), /Returns a number, never a string/);
  assert.match(job(b.id, 'dossier.txt'), /Calculation fixed/);
  for (const p of ['api', 'app'])
    assert.equal(git(join(path, p), 'show', 'main:answer.cjs'), 'module.exports = 40');
  assert.deepEqual(readdirSync(join(root(), 'verify')), []);
  say('Show the last step.');
  await api.ticket({ id: b.id });
  say('yes');
  assert.equal((await api.respond({ id: b.id })).state, 'delivered');
  const dependent = await client.create({
    ...draft('app'),
    origin: 'chat',
    title: 'Use the new release',
    depends: [a.id],
    conditions: [{ id: a.id, stage: 'published' }],
  });
  assert.equal(dependent.blocked, 1);
  const before = await feed(client, '', 2000, { projects: ['app'] });
  say('Attest the release v2.1.0 of the API.');
  const received = await api.coordinate({
    action: 'attest',
    stage: 'published',
    id: a.id,
    reference: 'v2.1.0',
  });
  assert.equal(received.preview.sha, upstream.evidence.sha);
  await assert.rejects(api.coordinate({ action: 'confirm' }));
  assert.equal((await client.get(dependent.id)).ticket.blocked, 1);
  say('yes');
  const recorded = await api.coordinate({ action: 'confirm' });
  assert.equal(recorded.milestones[0].reference, 'v2.1.0');
  const changed = await feed(client, before.cursor, 2000, { projects: ['app'] });
  assert.equal(changed.rows.find((s) => s.id === dependent.id)?.kind, 'ready');
  assert.equal((await client.get(dependent.id)).ticket.attempts, 0);
  const delivered = (await client.get(a.id)).ticket;
  assert.equal(delivered.milestones[0].at, delivered.updated);
  await assert.rejects(
    client.change(delivered, 'attest', { stage: 'deployed', reference: 'wrong', sha: '1'.repeat(40) }),
    /commit/,
  );
  await assert.rejects(
    client.change(delivered, 'attest', {
      stage: 'published',
      reference: 'v3',
      sha: upstream.evidence.sha,
    }),
    /already/,
  );
  // Reproduce a pre-0.2.2 record on this synthetic store. The SQLite trigger
  // timestamps the event at the revision, but the body read the clock again.
  const at = delivered.updated + 1;
  const older = {
    stage: 'deployed',
    reference: 'deploy-42',
    by: delivered.milestones[0].by,
    at: at + 1,
  };
  const local = new DatabaseSync(join(root(), 'store.sqlite'));
  try {
    local
      .prepare(
        `UPDATE tickets SET rev=rev+1, updated=?, action='attest', detail=?,
       data=json_insert(data,'$.milestones[#]',json(?)) WHERE id=?`,
      )
      .run(at, `deployed · deploy-42 · ${delivered.evidence.sha}`, JSON.stringify(older), a.id);
  } finally {
    local.close();
  }
  // Replay to an isolated second store, with the same API as remote D1.
  const {
    value: { url, profile },
    close,
  } = await other.serve('board');
  const dest = new Client(profile, url);
  try {
    const folder = join(root(), '..', 'destination');
    mkdirSync(folder);
    writeFileSync(join(folder, 'profile.json'), JSON.stringify({ ...profile, url }));
    const migrate = (...flags) =>
      cli(path, 'store', 'migrate', '--profile', 'destination', '--all', ...flags);
    assert.deepEqual((await migrate()).interfaces, ['api → app']);
    assert.equal((await dest.me()).projects.length, 0);
    assert.equal((await migrate('--apply')).imported, 3);
    assert.equal((await migrate('--apply')).skipped, 3);
    assert.equal((await dest.request('/api/interfaces?consumer=app'))[0].contract, card.contract);
    assert.deepEqual((await dest.get(b.id)).ticket.evidence.peers, check.evidence.peers);
    const restored = (await dest.get(a.id)).ticket.milestones;
    assert.deepEqual(restored, [delivered.milestones[0], { ...older, at }]);
    assert.deepEqual((await client.get(a.id)).ticket.milestones[1], older);
    assert.equal((await dest.get(dependent.id)).ticket.blocked, 0);
    // A ticket that moved on at the source is extended at the destination.
    await client.change((await client.get(dependent.id)).ticket, 'note', { text: 'One more line' });
    const again = await migrate('--apply');
    assert.deepEqual([again.imported, again.skipped, again.updated], [0, 2, 1]);
    assert.equal((await dest.get(dependent.id)).events[1].detail, 'One more line');
  } finally {
    await close();
  }
});
test('Workspace consent expires if the other checkout changes before confirmation or before launch', async () => {
  const { path, api, say } = await setup('Moved base', ['first', 'second']);
  const second = join(path, 'second');
  const move = () =>
    git(
      second,
      '-c',
      'user.name=Studio',
      '-c',
      'user.email=studio@example.invalid',
      'commit',
      '--allow-empty',
      '-qm',
      'New base',
    );
  const preview = async () => {
    say('Fix both projects and run the jobs together.');
    await api.coordinate({
      action: 'plan',
      topic: 'New bases',
      design: 'Use a common numeric value.',
      tasks: [task('first'), task('second')],
      start: true,
    });
  };
  await preview();
  move();
  say('yes');
  await assert.rejects(api.coordinate({ action: 'confirm' }), /branches changed/);
  assert.equal((await client.list({ topic: 'New bases' })).total, 0);
  await preview();
  say('yes');
  const {
    steps: [a, b],
  } = await api.coordinate({ action: 'confirm' });
  move();
  say('yes');
  const report = await api.respond({ id: a.id });
  assert.equal(report.state, 'delivered');
  assert.equal(report.next, undefined);
  assert.deepEqual(
    call('resume', { rows: (await feed(client)).rows }),
    [],
    'Ran against a different checkout',
  );
  assert.equal((await client.get(b.id)).ticket.attempts, 0);
});
test('Two individual checks can pass while the joint verification fails. No approval or merge follows.', async () => {
  const { say, api } = await setup(
    'Disagreement',
    ['service', 'web'],
    `if [ -n "\${RELAIS_PROJECTS:-}" ]; then ! cmp "$RELAIS_PROJECTS/service/answer.cjs" answer.cjs; fi`,
  );
  say('Implement both fixes and run them.');
  await api.coordinate({
    action: 'plan',
    topic: 'Mismatch',
    design: 'Must differ.',
    tasks: [task('service'), task('web')],
    start: true,
  });
  say('yes');
  const {
    steps: [a, b],
  } = await api.coordinate({ action: 'confirm' });
  say('yes');
  await api.respond({ id: a.id });
  const stopped = await settled(b.id);
  assert.equal(stopped.state, 'paused', job(b.id, 'launcher.log'));
  assert.equal(stopped.evidence, undefined);
  assert.equal(stopped.delivery, undefined);
  assert.deepEqual(readdirSync(join(root(), 'verify')), []);
});
test('A request creates a blocker and a manager decision, never a cross-project job', async () => {
  const { say, api } = await setup('Requests', ['store', 'frontend']);
  say('Prepare a draft for the frontend.');
  const id = (await api.draft({ ...draft('frontend'), start: false, topic: 'Labels' })).split(' ')[0];
  say('Ask the store for labels.');
  const proposal = await api.coordinate({
    action: 'request',
    id,
    provider: 'store',
    title: 'Need item labels',
    scope: ['answer.cjs'],
    criteria: 'Labels are present.',
  });
  assert.equal(proposal.preview.blocks, id);
  say('oui');
  const { target } = await api.coordinate({ action: 'confirm' });
  const request = (await client.get(target)).ticket;
  assert.equal(request.point.kind, 'request');
  const signals = (await feed(client)).rows.filter((s) => s.id === target);
  assert.equal(signals[0].kind, 'request');
  assert.equal((await client.get(id)).ticket.blocked, 1);
  say('Show the request');
  await api.ticket({ id: target });
  say('non');
  assert.equal((await api.respond({ id: target })).state, 'retired');
  assert.equal((await feed(client)).rows.find((s) => s.id === id).kind, 'blocked');
  assert.equal((await client.get(id)).ticket.usage.requests, 0);
});
test('A snapshot is pinned, contains no Git metadata, symlinks, credentials or work in progress', async () => {
  assert(!hasJointCheck('echo RELAIS_PROJECTS'));
  assert(hasJointCheck('node test.cjs "$RELAIS_PROJECTS/api"'));
  assert(hasJointCheck(`node -e "require(process.env.RELAIS_PROJECTS + '/api')"`));
  const { path } = await setup('Snapshots', ['source']);
  const cwd = join(path, 'source');
  writeFileSync(join(cwd, '.env'), 'placeholder');
  symlinkSync('answer.cjs', join(cwd, 'alias'));
  git(cwd, 'add', '.');
  git(
    cwd,
    '-c',
    'user.name=Studio',
    '-c',
    'user.email=studio@example.invalid',
    'commit',
    '-qm',
    'Fixture',
  );
  const sha = git(cwd, 'rev-parse', 'HEAD');
  writeFileSync(join(cwd, 'answer.cjs'), 'new answer');
  git(
    cwd,
    '-c',
    'user.name=Studio',
    '-c',
    'user.email=studio@example.invalid',
    'commit',
    '-qam',
    'Replacement',
  );
  git(cwd, 'replace', sha, git(cwd, 'rev-parse', 'HEAD'));
  writeFileSync(join(cwd, 'answer.cjs'), 'uncommitted');
  let tmp;
  await snapshots([{ project: 'source', sha }], async (folder) => {
    tmp = folder;
    assert.deepEqual(readdirSync(join(folder, 'source')).sort(), ['answer.cjs', 'mode.txt']);
    assert.equal(readFileSync(join(folder, 'source', 'answer.cjs'), 'utf8'), 'module.exports = 40\n');
  });
  assert.equal(existsSync(tmp), false);
});
test('Local coordination accounting deduplicates sends and the first reply. A user prompt ends attribution.', async () => {
  const path = join(home, 'records');
  mkdirSync(path);
  const user = (content) => ({ type: 'user', uuid: content, message: { content } });
  const model = (requestId, send = false) => ({
    type: 'assistant',
    requestId,
    message: {
      usage: { input_tokens: 10, cache_read_input_tokens: 20, output_tokens: 1 },
      content: send ? [{ type: 'tool_use', name: 'SendMessage', id: 's' }] : [],
    },
  });
  const rows = [
    user('<teammate-message>'),
    model('a', true),
    model('a', true),
    user('[team bridge]'),
    user('private question'),
    model('b'),
    user('<teammate-message>'),
    model('c'),
    user('[team bridge]'),
    {
      ...model('d'),
      message: {
        ...model('d').message,
        content: [{ type: 'tool_use', name: 'mcp__team__team_send', id: 'custom' }],
      },
    },
  ];
  writeFileSync(
    join(path, 'chat.jsonl'),
    rows.map((r) => JSON.stringify({ ...r, timestamp: '2026-03-05T00:00:00Z' })).join('\n'),
  );
  const report = await measure([path], Date.parse('2026-03-04'), Date.parse('2026-03-06'), {
    sendTool: 'team_send',
    incomingPrefix: '[team bridge]',
  });
  assert.equal(report.all.requests, 4);
  assert.equal(report.uniqueSendTools, 2);
  assert.equal(report.afterIncoming.requests, 3);
  assert.equal(report.sendOrReceive.requests, 3);
  assert.equal(report.sendOrReceive.tokens, 93);
  const standard = await measure([path], Date.parse('2026-03-04'), Date.parse('2026-03-06'));
  assert.equal(standard.sendOrReceive.requests, 2);
  assert.doesNotMatch(JSON.stringify(report), /private question/);
});

test('A suspended consumer can request a change, release its slot and resume only after the requested work lands', async () => {
  const { say, api, path } = await setup('Shared tooling', ['dependent', 'toolkit']);
  say('Fix the value on the client.');
  const question = await api.draft({ ...draft('dependent'), route: 'delegated' });
  assert.equal(question.point.kind, 'question');
  say('Ask the toolkit for this fix and resume after delivery.');
  const preview = await api.coordinate({
    action: 'request',
    id: question.id,
    provider: 'toolkit',
    scope: ['answer.cjs'],
    title: 'Expose answer',
    criteria: 'The toolkit returns a number',
    start: true,
  });
  assert.equal(preview.preview.resumeAfterDelivery, 'PC');
  say('yes');
  const { source, target } = await api.coordinate({ action: 'confirm' });
  assert.equal(source.blocked, 1);
  const scope = { projects: ['dependent'] };
  const before = await feed(client, '', 4000, scope);
  assert(!before.rows.some((s) => s.id === source.id));
  say('Show the incoming request.');
  await api.ticket({ id: target });
  say('oui');
  const accepted = await api.respond({ id: target });
  assert.equal(accepted.state, 'open');
  assert.equal((await client.get(target)).ticket.usage.requests, 0);
  say('Please run ' + target);
  const ready = await api.dispatch({ id: target });
  assert.equal(ready.point.kind, 'delivery');
  say('oui');
  await api.respond({ id: target });
  const after = await feed(client, before.cursor, 4000, scope);
  assert.equal(after.rows.find((s) => s.id === source.id).kind, 'ready');
  assert.equal(after.rows.find((s) => s.id === source.id).resume, 1);
  const runs = call('resume', { rows: after.rows });
  assert.equal(runs.length, 1);
  const result = await settled(source.id);
  assert.equal(result.point.kind, 'delivery', job(source.id, 'launcher.log'));
  assert.equal(result.attempts, 2);
  assert.equal(result.questions, 1);
  assert.equal(result.usage.requests, 2);
  assert.equal(git(join(path, 'dependent'), 'show', 'main:answer.cjs'), 'module.exports = 40');
});
// Last: the interface it publishes would join the migration above.
test('An approval that starts the next ticket still reaches the model', async () => {
  const { scope, path } = await setup('Chained work', ['lib', 'site']);
  const views = { atEnd: true };
  const { say, send, api, end } = conversation(scope.projects, path, true, scope, views);
  const card = { provider: 'lib', consumer: 'site', contract: 'Returns a number.', requests: true };
  say('Publish the interface for the site.');
  await api.coordinate({ action: 'publish', ...card });
  say('oui');
  await api.coordinate({ action: 'confirm' });
  say('Fix both projects and run the jobs together.');
  await api.coordinate({
    action: 'plan',
    topic: 'Chain',
    design: 'Use a common numeric value.',
    tasks: [task('lib'), { ...task('site'), uses: ['lib'] }],
    start: true,
  });
  say('Yes');
  const { steps, result } = await api.coordinate({ action: 'confirm' });
  assert.equal(result.point?.kind, 'delivery', JSON.stringify(result));
  await end('Here is the change.');
  await pause(1600);
  const told = await send('I reviewed and approve.');
  assert.match(told, /integrated it in relais\/lib\/integration/);
  assert.ok(told.includes('Next in line') && told.includes(steps[1].id), told);
  const next = await settled(steps[1].id);
  await client.change(next, 'retire');
});
// An accepted plan for two projects, whose first ticket waits for its approval.
const planned = async (topic, provider, consumer) => {
  const check = regression.replace('/api/', `/${provider}/`);
  const { api, say, path } = await setup(topic, [provider, consumer], check);
  say('Publish the interface for the other one.');
  const card = { provider, consumer, contract: 'Returns a number.', requests: true };
  await api.coordinate({ action: 'publish', ...card });
  say('yes');
  await api.coordinate({ action: 'confirm' });
  say('Fix both projects and run the jobs together.');
  await api.coordinate({
    action: 'plan',
    topic,
    design: 'Use a common numeric value.',
    tasks: [task(provider), { ...task(consumer), uses: [provider] }],
    start: true,
  });
  say('yes');
  const { steps } = await api.coordinate({ action: 'confirm' });
  const approve = (id) => {
    say('yes');
    return api.respond({ id });
  };
  // It goes as far as its own approval.
  const ends = async (id) => {
    const t = await settled(id);
    assert.equal(t.point?.kind, 'delivery', job(id, 'launcher.log'));
    await client.change(t, 'retire');
  };
  return { ids: steps.map((step) => step.id), path, approve, ends };
};
test('The next ticket of an accepted plan starts a little later if its launch was refused', async (t) => {
  process.env.RELAIS_TEST_RETRY_MS = '1000';
  t.after(() => delete process.env.RELAIS_TEST_RETRY_MS);
  const { ids, approve, ends } = await planned('Refused step', 'lead', 'tail');
  const [first, next] = ids;
  // What a launch leaves here when it ends before any work. No process has such
  // a number.
  const permit = join(root(), 'jobs', next, 'next.json.spent');
  writeFileSync(permit, JSON.stringify({ pid: 2 ** 30, stamp: 'gone' }));
  const report = await approve(first);
  assert.deepEqual([report.state, report.next], ['delivered', undefined]);
  const { rows } = await feed(client);
  let started = [];
  for (let n = 0; n < 50 && !started.length; n++) {
    await pause(100);
    started = call('resume', { rows });
  }
  assert.deepEqual(
    started.map((row) => row.id),
    [next],
  );
  await ends(next);
});
// Its launch has nowhere to write, or the folder of its project is not there.
for (const moved of [false, true])
  test(`An approval stands when the next ticket of its plan cannot start · ${moved ? 'moved' : 'no log'}`, async () => {
    const names = moved ? ['north', 'south'] : ['front', 'back'];
    const { ids, path, approve, ends } = await planned('Stuck in ' + names[1], ...names);
    const [first, next] = ids;
    const log = join(root(), 'jobs', next, 'launcher.log');
    const folder = join(path, names[1]);
    if (moved) renameSync(folder, folder + '.away');
    else mkdirSync(log);
    const report = await approve(first);
    assert.equal(report.state, 'delivered');
    assert.deepEqual([report.next.id, report.next.started], [next, false]);
    assert.ok(report.next.why.length > 10, report.next.why);
    assert.match(report.instruction, /next ticket has not started, and why/);
    if (moved) renameSync(folder + '.away', folder);
    else rmdirSync(log);
    const { rows } = await feed(client);
    assert.deepEqual(
      call('resume', { rows }).map((row) => row.id),
      [next],
    );
    await ends(next);
  });
