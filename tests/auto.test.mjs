// Work that goes on with no person at the keyboard: the project's own rule
// approves, the service starts what was asked for, and an approved delivery
// is merged then deployed. Everything here is off by default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { bin, fixture, until } from './fixtures/native.mjs';
import { waitForEdit } from './fixtures/worktree.mjs';

// The smallest picture there is.
const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const start = (t, mode = 'normal') => {
  // Stopped before the folder it writes in is removed.
  const services = [];
  t.after(async () => {
    for (const child of services)
      if (child.exitCode === null && !child.signalCode) {
        child.kill();
        await once(child, 'exit');
      }
  });
  const f = fixture(t, mode, false);
  f.service = (path = bin) => {
    const child = spawn(path, ['service', 'run'], { cwd: f.cwd, env: f.env });
    services.push(child);
    let log = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (log += d));
    return { log: () => log, child };
  };
  f.roles = (id) => f.cli('runs', id).map((r) => r.role);
  // What the service has launched for a ticket: each time leaves its permit.
  f.launches = (id, kind) =>
    readdirSync(join(marker(f, id), '..')).filter((name) => name.startsWith(kind));
  f.get = (id) => f.cli('show', id).ticket;
  f.said = (id) => f.cli('show', id).events.map((e) => e.action + ' · ' + e.detail);
  f.rule = () => f.cli('admin', 'update-project', 'demo', '--approval', 'checks');
  // What Claude Code keeps of the person's answer about this repository.
  f.trust = (accepted) => {
    const projects = { [f.cwd]: { hasTrustDialogAccepted: accepted } };
    mkdirSync(f.env.CLAUDE_CONFIG_DIR, { recursive: true });
    writeFileSync(join(f.env.CLAUDE_CONFIG_DIR, '.claude.json'), JSON.stringify({ projects }));
  };
  // What the service has set aside today for each ticket or bundle.
  f.grants = () =>
    JSON.parse(readFileSync(join(f.dir, 'profiles', 'local', 'service.json'), 'utf8')).demo;
  // Two tasks delivered together, on a project whose checks accept any value.
  f.bundle = (...options) => {
    const check = 'node --check answer.cjs';
    f.cli('init', '--project', 'demo', '--regression', check, ...options);
    const file = join(f.tmp, 'bundle.json');
    const tasks = [
      { title: 'Calculation', criteria: 'Return 42', scope: ['answer.cjs'] },
      { title: 'Note', criteria: 'Write 42', scope: ['notes.txt'] },
    ];
    writeFileSync(file, JSON.stringify({ topic: 'The answer', design: 'Together', tasks }));
    return f.cli('bundle', file).tickets;
  };
  // A remote to merge into, read as anyone else would.
  f.remote = () => {
    const remote = join(f.tmp, 'origin.git');
    f.git('init', '--bare', '-b', 'main', '-q', remote);
    f.git('remote', 'add', 'origin', remote);
    f.git('push', '-q', 'origin', 'main');
    f.git('config', 'user.name', 'Dev');
    f.git('config', 'user.email', 'dev@example.test');
    return () => f.git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0];
  };
  // Someone else pushes a file to the base, or removes it there, and this
  // checkout never pulls. As a script, it does so once, when a check calls it.
  f.colleague = (file, text, ...more) => {
    const there = join(f.tmp, 'colleague'),
      script = join(f.tmp, 'push.sh');
    f.git('clone', '-q', join(f.tmp, 'origin.git'), there);
    const lines = [
      'set -e',
      `cd '${there}'`,
      '[ ! -f .git/pushed ] || exit 0',
      text === undefined ? `rm ${file}` : `echo '${text}' > ${file}`,
      ...more,
      'git add .',
      'git -c user.name=C -c user.email=c@localhost commit -qm Theirs',
      'git push -q origin HEAD:main',
      ': > .git/pushed',
    ];
    writeFileSync(script, lines.join('\n') + '\n');
    return `sh '${script}'`;
  };
  return f;
};

test('A person approves, unless the project lets its checks do it', (t) => {
  const f = start(t);
  assert.equal(f.cli('projects')[0].approval, 'person');
  const asked = f.draft('--start');
  assert.deepEqual([asked.state, asked.point.kind], ['approval', 'delivery']);
  f.cli('retire', asked.id);
  f.rule();
  assert.equal(f.cli('projects')[0].approval, 'checks');
  const ticket = f.draft('--topic', 'Again', '--start');
  assert.deepEqual([ticket.state, ticket.evidence.approval], ['delivered', 'auto:checks']);
  assert.deepEqual(f.roles(ticket.id), ['worker']);
  // The history says that nobody has approved.
  assert.ok(
    f.said(ticket.id).some((s) => /^submit · .*\n\nApproved by the rule of the project/s.test(s)),
  );
  const french = f.run('show', ticket.id, '--lang', 'fr').stdout;
  assert.match(french, /Validé par la règle du projet : les contrôles sont passés\./);
});

test('A sensitive delivery is approved by its review, and only a favourable one', (t) => {
  const f = start(t);
  f.rule();
  f.cli('init', '--project', 'demo', '--sensitive', '*.cjs');
  const ticket = f.draft('--start');
  assert.deepEqual([ticket.state, ticket.evidence.approval], ['delivered', 'auto:review']);
  assert.deepEqual(f.roles(ticket.id), ['worker', 'review']);
});

test('A project without reviews still has a sensitive change read, unless a person approves it', (t) => {
  const f = start(t);
  f.cli('init', '--project', 'demo', '--sensitive', '*.cjs', '--review', 'never');
  const shown = f.draft('--start');
  assert.deepEqual([shown.state, f.roles(shown.id)], ['approval', ['worker']]);
  f.cli('retire', shown.id);
  // With automatic landing, it is read and waits all the same.
  f.cli('init', '--project', 'demo', '--auto-land');
  const held = f.draft('--topic', 'Again', '--start');
  assert.deepEqual([held.state, f.roles(held.id)], ['approval', ['worker', 'review']]);
  f.cli('retire', held.id);
  f.rule();
  const ruled = f.draft('--topic', 'Once more', '--start');
  assert.deepEqual([ruled.state, ruled.evidence.approval], ['delivered', 'auto:review']);
  assert.deepEqual(f.roles(ruled.id), ['worker', 'review']);
});

test('What only a person can judge still waits for them', (t) => {
  const f = start(t);
  f.rule();
  assert.equal(f.draft('--proof', 'visual', '--start').state, 'approval');
  f.cli('tune', '--flow', 'guided');
  // The guided path lists what the session has assumed.
  writeFileSync(join(f.cwd, 'mode.txt'), 'ask');
  f.git('-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qam', 'mode');
  assert.equal(f.draft('--topic', 'Question', '--start').state, 'waiting');
});

test('A ticket waits for its time and is not ready before', async (t) => {
  const f = start(t);
  f.rule();
  const later = f.draft('--not-before', '+2h', '--start');
  assert.deepEqual([later.state, later.started], ['open', true]);
  assert.ok(later.notBefore > Date.now() + 7_000_000);
  assert.equal(f.cli('status', '--ready').total, 0);
  assert.match(f.run('show', later.id).stdout, /Not before · \d{4}-/);
  assert.equal(f.cli('status').tickets[0].ready, false);
  const now = f.cli('edit', later.id, '--not-before', '');
  assert.equal(now.notBefore, undefined);
  f.cli('launch', later.id);
  assert.equal(f.cli('status', '--ready').total, 1);
  assert.match(f.run('edit', later.id, '--not-before', 'tomorrow').stderr, /--not-before 02:00/);
  // Asked for by name, it starts whatever its date.
  f.cli('edit', later.id, '--not-before', '+1h');
  assert.equal(f.cli('go', later.id).state, 'delivered');
});

test('The service starts what was asked for, when its turn and its time come', async (t) => {
  const f = start(t, 'report');
  f.rule();
  assert.match(f.run('init', '--project', 'demo', '--auto-start').stderr, /--day-budget USD/);
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const first = f.draft('--proof', 'report', '--topic', 'One');
  f.cli('launch', first.id);
  const idle = f.draft('--proof', 'report', '--topic', 'Two');
  const run = f.service();
  await until(() => f.get(first.id).state === 'delivered', 'a ticket asked for before the start');
  // Asked for while it runs, and one that follows another.
  const next = f.draft('--proof', 'report', '--topic', 'Three', '--depends', idle.id);
  f.cli('launch', next.id);
  const soon = f.draft(
    '--proof',
    'report',
    '--topic',
    'Four',
    '--not-before',
    new Date(Date.now() + 2500).toISOString(),
  );
  f.cli('launch', soon.id);
  await until(() => f.get(soon.id).state === 'delivered', 'a ticket whose time has come');
  assert.deepEqual([f.get(idle.id).state, f.get(next.id).state], ['open', 'open']);
  f.cli('launch', idle.id);
  await until(() => f.get(next.id).state === 'delivered', 'a ticket and the one that follows it');
  assert.equal(f.cli('runs', next.id).length, 1);
  assert.match(run.log(), /Service ready · local/);
  assert.equal(run.log().match(/Started R-/g).length, 4);
  // One at a time for a profile.
  assert.match(f.run('service', 'run').stderr, /already runs/);
});

test('A job whose process died frees its place without a word from anyone', async (t) => {
  const ways = {
    service: (f) => f.service(),
    conversation: (f) => f.run('--name', 'Back'),
    // The next one needs the only place of the project.
    launch: (f) => assert.equal(f.draft('--topic', 'Next', '--start').state, 'approval'),
  };
  for (const [name, back] of Object.entries(ways)) {
    const f = start(t, 'wait');
    const { id } = f.draft();
    const { pid } = f.cli('go', id, '--background');
    await waitForEdit(f.git, id);
    process.kill(pid, 'SIGKILL');
    writeFileSync(join(f.cwd, 'mode.txt'), 'normal');
    f.git('-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qam', 'mode');
    back(f);
    await until(() => f.get(id).state === 'paused', 'the ticket freed by: ' + name);
    assert.equal(f.get(id).point.kind, 'machine');
    assert.equal(f.git('show', 'relais/demo/' + id + ':answer.cjs'), 'module.exports = 41');
  }
});

test('A review that dies frees the ticket a person has worked on', async (t) => {
  const f = start(t, 'wait');
  f.cli('init', '--project', 'demo', '--sensitive', '*.cjs');
  const { id } = f.draft();
  const { worktree } = f.cli('go', id, '--manual');
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  assert.equal(f.cli('finish', id, 'The answer is 42').state, 'review');
  const review = spawn(bin, ['review', id], { cwd: f.cwd, env: f.env, stdio: 'ignore' });
  const job = join(f.dir, 'profiles', 'local', 'jobs', id, 'running.json');
  await until(() => existsSync(job), 'the review');
  review.kill('SIGKILL');
  await once(review, 'exit');
  f.service();
  await until(() => f.get(id).state === 'paused', 'the ticket freed');
  const { point } = f.get(id);
  assert.deepEqual([point.kind, point.step], ['machine', 'review']);
});

test('Without quota the service holds its starts, then takes the ticket up where it was', async (t) => {
  for (const [mode, cuts] of [
    ['report-quota', 1],
    ['report-down', 2],
  ]) {
    const f = start(t, mode);
    // With a known reset, the first wait of five minutes is not used.
    if (mode === 'report-down') f.env.RELAIS_TEST_OUTAGE_MS = '1500';
    f.rule();
    f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
    const ids = ['One', 'Two'].map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
    for (const id of ids) f.cli('launch', id);
    const run = f.service();
    await until(() => /Launches wait until \d{4}-/.test(run.log()), 'the hold of ' + mode);
    const cut = await until(() => ids.find((id) => f.get(id).state === 'paused'), 'the pause');
    const next = ids.find((id) => id !== cut);
    assert.equal(f.get(cut).point.kind, 'machine');
    // The next ticket is not started to fail in its turn.
    assert.deepEqual([f.get(next).state, f.get(next).attempts], ['open', 0]);
    const all = () => ids.every((id) => f.get(id).state === 'delivered');
    await until(all, 'both tickets after ' + mode, 40000);
    assert.equal(f.said(cut).filter((s) => s.startsWith('incident')).length, cuts);
    assert.equal(f.said(next).filter((s) => s.startsWith('incident')).length, 0);
    // What the session had read is not paid for again.
    const runs = f.cli('runs', cut);
    if (mode === 'report-quota') {
      assert.deepEqual(
        runs.map((r) => r.resume),
        [false, true],
      );
      assert.equal(runs[0].session, runs[1].session);
      // Both parts of its work share the budget of one ticket.
      const [whole, other] = [cut, next].map((id) => f.grants()[id].usd);
      assert.ok(Math.abs(whole - other) < 1e-6, JSON.stringify(f.grants()));
    } else assert.equal(f.get(cut).calls.partial, 0);
    assert.ok(!existsSync(join(f.dir, 'profiles', 'local', 'outage.json')));
  }
});

test('New tickets wait while this machine is saturated, and what was begun goes on', async (t) => {
  const f = start(t, 'wait');
  f.env.RELAIS_TEST_MINUTE_MS = '200';
  // What the kernel says of the last minute.
  const press = (processors, memory = 0) => {
    mkdirSync(f.env.RELAIS_TEST_PRESSURE, { recursive: true });
    // What holds them back before still does until the second one is written.
    for (const [what, share] of Object.entries({ memory, cpu: processors })) {
      const line = (kind, n) => `${kind} avg10=0.00 avg60=${n}.00 avg300=0.00 total=1\n`;
      const file = join(f.env.RELAIS_TEST_PRESSURE, what);
      writeFileSync(file + '.new', line('some', share) + line('full', 0));
      renameSync(file + '.new', file);
    }
  };
  f.rule();
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const begun = f.draft('--topic', 'One').id;
  f.cli('launch', begun);
  const run = f.service();
  await waitForEdit(f.git, begun);
  const next = f.draft('--topic', 'Two', '--proof', 'report').id;
  f.cli('launch', next);
  assert.match(f.cli('doctor').saturation, /^not measured by this kernel/);
  press(95);
  assert.equal(f.cli('doctor').saturation, 'holds new tickets back above 60%');
  // Cut, the one under way goes on here all the same.
  writeFileSync(join(f.cwd, 'mode.txt'), 'normal');
  f.git('-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qam', 'mode');
  process.kill(JSON.parse(readFileSync(marker(f, begun), 'utf8')).pid, 'SIGKILL');
  await until(() => f.get(begun).state === 'delivered', 'the ticket under way', 40000);
  await until(() => /This machine is saturated\./.test(run.log()), 'the hold');
  const shown = f.run('status', '--plan').stdout;
  assert.match(shown, /saturated.* · 95% of the time without a free processor, limit 60%/);
  const waits = async (why) => {
    await pause(1500);
    assert.deepEqual([f.get(next).state, f.get(next).attempts], ['open', 0], why);
  };
  await waits('no processor');
  press(20, 30);
  await waits('no memory');
  assert.match(f.run('status', '--plan').stdout, /30% of the time short of memory, limit 15%/);
  // It is told once, however long it lasts, and no event says that it is over.
  assert.equal(run.log().match(/This machine is saturated/g).length, 1);
  press(20, 5);
  await until(() => f.get(next).state === 'delivered', 'the next ticket', 40000);
  assert.doesNotMatch(f.run('status', '--plan').stdout, /saturated/);
  // The limit belongs to the machine, and may be lifted.
  assert.match(f.run('init', '--max-pressure', '90').stderr, /tune --max-pressure/);
  press(100);
  assert.equal(f.cli('tune', '--max-pressure', '0').maxPressure, 0);
  const last = f.draft('--topic', 'Three', '--proof', 'report').id;
  f.cli('launch', last);
  await until(() => f.get(last).state === 'delivered', 'a ticket with no limit', 40000);
});

test('A limit holds the account that met it, and no other one', async (t) => {
  const f = start(t, 'report-accounts');
  Object.assign(f.env, { RELAIS_TEST_MINUTE_MS: '200', RELAIS_TEST_OUTAGE_MS: '400' });
  const config = f.env.CLAUDE_CONFIG_DIR;
  mkdirSync(config, { recursive: true });
  const sign = (account) =>
    writeFileSync(join(config, '.credentials.json'), JSON.stringify({ account }));
  sign('zero');
  f.rule();
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const ids = ['One', 'Two'].map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
  for (const id of ids) f.cli('launch', id);
  f.service();
  const cut = await until(() => ids.find((id) => f.get(id).state === 'paused'), 'the pause');
  const next = ids.find((id) => id !== cut);
  const refused = () => f.said(cut).filter((s) => s.startsWith('incident')).length;
  const held = () => /Launches wait until/.test(f.run('status', '--plan').stdout);
  // The session had moved to "one" when it was refused. Nobody can say which
  // of the two accounts was: a start on the one in use tells it. "Two" has no
  // quota left either. Back to "one", nothing is tried before its time.
  for (const [account, starts] of [
    ['one', 2],
    ['two', 3],
    ['one', 3],
  ]) {
    sign(account);
    await until(() => refused() === starts, 'the limit of ' + account);
    await pause(1500);
    assert.deepEqual([refused(), held(), f.get(next).attempts], [starts, true, 0], account);
  }
  // What is kept tells the accounts apart and names none.
  const outage = join(f.dir, 'profiles', 'local', 'outage.json');
  const kept = Object.keys(JSON.parse(readFileSync(outage, 'utf8')));
  assert.equal(kept.filter((key) => /^[0-9a-f]{64}$/.test(key)).length, 2, String(kept));
  assert.equal(kept.length, 2);
  sign('three');
  const all = () => ids.every((id) => f.get(id).state === 'delivered');
  await until(all, 'both tickets on the last account', 40000);
  // The whole of it in one session.
  const runs = f.cli('runs', cut);
  assert.deepEqual(
    runs.map((r) => [r.resume, r.session === runs[0].session]),
    [false, true, true, true].map((resume) => [resume, true]),
  );
  assert.ok(!existsSync(outage));
});

test('A question Claude Code asks before it starts is left to a person, and holds the next tickets', async (t) => {
  const f = start(t, 'report');
  // Long enough for the list to say what the agent waits for.
  f.env.RELAIS_TEST_ANSWER_MS = '16000';
  f.rule();
  f.trust(false);
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const ids = ['One', 'Two'].map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
  for (const id of ids) f.cli('launch', id);
  const run = f.service();
  const list = () => f.run('status', '--plan').stdout;
  const asks =
    / · waits for your answer: Claude Code startup · tmux -L claude-relais attach-session -t =R-/;
  await until(() => asks.test(list()), 'the question in the list', 40000);
  assert.match(f.run('status').stdout, asks);
  const cut = await until(() => ids.find((id) => f.get(id).state === 'paused'), 'the pause', 40000);
  const next = ids.find((id) => id !== cut);
  const { point, usage, calls } = f.get(cut);
  assert.equal(point.kind, 'return');
  assert.match(point.text, /^Claude Code asks something before it starts\. Open claude once /);
  // Nothing was sent: that cost is known.
  assert.deepEqual([usage.requests, usage.usd, calls.partial], [0, 0, 0]);
  // The next one would meet the same question.
  const held = `The next tickets wait for ${cut}, stopped by a question of Claude Code. Answer it, then: claude-relais go ${cut}`;
  await until(() => run.log().includes('demo · ' + held), 'the hold');
  assert.ok(list().split('\n').includes(held), list());
  await pause(1500);
  assert.deepEqual([f.get(next).state, f.get(next).attempts], ['open', 0]);
  // Answered in Claude Code, then resumed by the person.
  f.trust(true);
  f.cli('go', cut);
  await until(() => ids.every((id) => f.get(id).state === 'delivered'), 'both tickets', 40000);
});

test('Asked to go on while that question still waits, one ticket at a time finds it out', async (t) => {
  const f = start(t, 'report');
  Object.assign(f.env, { RELAIS_TEST_ANSWER_MS: '4000', RELAIS_TEST_RETRY_MS: '400' });
  f.rule();
  f.trust(false);
  f.cli('admin', 'update-project', 'demo', '--parallel', '2');
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const ids = ['One', 'Two'].map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
  const goOn = (...some) => some.forEach((id) => f.cli('launch', id));
  const cut = () => ids.filter((id) => f.get(id).state === 'paused' && !f.get(id).point.until);
  const tries = () => ids.map((id) => f.get(id).attempts).sort();
  goOn(...ids);
  const run = f.service();
  const all = (check, what) => until(check, () => what + ' · ' + run.log(), 40000);
  await all(() => cut().length === 2, 'both pauses');
  assert.deepEqual(tries(), [1, 1]);
  goOn(...ids);
  await all(() => tries()[1] === 2 && cut().length === 1, 'the end of the next try');
  await pause(1500);
  assert.deepEqual([tries(), cut().length], [[1, 2], 1]);
  // Once it is answered, both go on.
  f.trust(true);
  goOn(...cut());
  await all(() => ids.every((id) => f.get(id).state === 'delivered'), 'both tickets');
  assert.deepEqual(tries(), [2, 3]);
});

test('A project Claude Code does not trust yet is told so before its agents open', (t) => {
  const f = start(t);
  const init = (...args) => f.cli('init', '--project', 'demo', ...args)[0].notice;
  const way = `demo is not trusted in Claude Code yet: its agents would find the question with nobody to answer. To answer it now: cd '${f.cwd}' && claude`;
  f.trust(false);
  // Its tickets start by hand: whoever starts them answers.
  assert.equal(init(), undefined);
  assert.equal(init('--auto-start', '--day-budget', '5'), way);
  // Another notice does not hide it.
  const idle = 'No file matches these sensitive paths yet: absent/**';
  assert.equal(init('--sensitive', 'absent/**'), `${way}\n${idle}`);
  assert.equal(f.cli('doctor').notice, way);
  const said = () => [f.run('service', 'status'), f.run('status', '--plan')].map((r) => r.stdout);
  for (const text of said()) assert.ok(text.split('\n').includes(way), text);
  f.trust(true);
  assert.equal(init(), undefined);
  assert.equal(f.cli('doctor').notice, undefined);
  for (const text of said()) assert.doesNotMatch(text, /not trusted/);
});

test('A bundle cut in its second step is taken up again by the service that started it', async (t) => {
  const f = start(t, 'series-quota');
  f.rule();
  const [first, last] = f.bundle('--auto-start', '--day-budget', '50', '--budget', '2');
  f.cli('launch', first.id);
  const run = f.service();
  await until(() => f.get(last.id).state === 'paused', 'the cut', 40000);
  assert.equal(f.get(first.id).state, 'delivered');
  await until(() => f.get(last.id).state === 'delivered', 'the second step', 40000);
  assert.match(run.log(), new RegExp('Resumed ' + last.id));
  // Cut or not, all its steps share the budget of one ticket.
  const { [last.id]: grant, ...others } = f.grants();
  assert.deepEqual([others, grant.steps], [{}, [first.id, last.id]]);
  assert.ok(Math.abs(grant.usd - 2) < 1e-6, String(grant.usd));
});

test('A bundle withdrawn while it runs starts none of its next steps', async (t) => {
  for (const words of ['launch', 'stop']) {
    const f = start(t, 'series');
    f.rule();
    const [began, gate] = ['began', 'gate'].map((name) => join(f.tmp, name));
    writeFileSync(gate, '');
    const check = `: > '${began}'; while [ -e '${gate}' ]; do sleep 0.1; done; node --check answer.cjs`;
    const auto = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
    const [first, last] = f.bundle('--check', check, ...auto);
    f.cli('launch', last.id);
    f.service();
    await until(() => existsSync(began), 'the first step');
    // The bundle is named by its last ticket, which nothing works on yet.
    f.cli(words, last.id, ...(words === 'launch' ? ['--off'] : []));
    assert.equal(f.get(last.id).started, false);
    rmSync(gate);
    const settled = () => ['delivered', 'paused'].includes(f.get(first.id).state);
    await until(settled, 'the end of the first step', 40000);
    // Told to stop, it all stops. Withdrawn, what runs goes to its end.
    assert.equal(f.get(first.id).state, words === 'stop' ? 'paused' : 'delivered');
    await pause(2500);
    assert.deepEqual([f.get(last.id).state, f.get(last.id).attempts], ['open', 0], words);
  }
});

test('A ticket cut by the quota waits for the person who took its start back, or changed it', async (t) => {
  for (const words of ['stop', 'edit']) {
    const f = start(t, 'report-quota');
    f.rule();
    f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
    const ids = ['One', 'Two'].map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
    for (const id of ids) f.cli('launch', id);
    f.service();
    const cut = await until(() => ids.find((id) => f.get(id).state === 'paused'), 'the pause', 40000);
    const [next] = ids.filter((id) => id !== cut);
    const held = f.cli(words, cut, ...(words === 'edit' ? ['--criteria', 'Compare three values'] : []));
    assert.deepEqual([held.state, held.started], ['paused', false]);
    // The other one shows that the wait is over.
    await until(() => f.get(next).state === 'delivered', 'the next ticket', 40000);
    assert.deepEqual([f.get(cut).state, f.get(cut).attempts], ['paused', 1], words);
    assert.equal(f.cli('go', cut).state, 'delivered');
  }
});

test('A cut ticket that is put off goes on in its time', async (t) => {
  const f = start(t, 'report-quota');
  f.rule();
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const ids = ['One', 'Two'].map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
  for (const id of ids) f.cli('launch', id);
  f.service();
  const cut = await until(() => ids.find((id) => f.get(id).state === 'paused'), 'the pause', 40000);
  const [next] = ids.filter((id) => id !== cut);
  f.cli('edit', cut, '--not-before', '+2h');
  await until(() => f.get(next).state === 'delivered', 'the next ticket', 40000);
  assert.deepEqual([f.get(cut).state, f.get(cut).attempts], ['paused', 1]);
  const [[, turn, why]] = turns(f.cli('status', '--plan')).filter(([id]) => id === cut);
  assert.ok(turn === 'waits' && why.startsWith('not before '), why);
  // Nothing else than its time tells the service.
  f.cli('edit', cut, '--not-before', new Date(Date.now() + 3000).toISOString());
  await until(() => f.get(cut).state === 'delivered', 'its time', 40000);
});

test('The next ticket by hand is the one that was cut, whoever had started it', (t) => {
  const f = start(t, 'report-quota');
  const [first, next] = ['One', 'Two'].map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
  f.cli('launch', first);
  f.run('go', next);
  assert.equal(f.get(next).state, 'paused');
  assert.deepEqual(turns(f.cli('status', '--plan')), [
    [next, 'next', 'goes on where it was cut'],
    [first, 'waits', 'no free place · 1/1'],
  ]);
  assert.match(f.run('status', '--plan').stdout, /side by side.* update-project demo --parallel 3/);
  const done = f.cli('go');
  assert.deepEqual([done.id, done.state, done.attempts], [next, 'approval', 2]);
});

test('An answer takes the whole bundle up again, on the budget it was given', (t) => {
  const f = start(t, 'series-ask');
  const [first, last] = f.bundle('--flow', 'guided');
  // As the service or a conversation would start it.
  f.env.RELAIS_MANAGED = '1';
  f.run('bundle', last.id, '--start', '--budget', '0.5');
  assert.deepEqual([f.get(first.id).state, f.get(last.id).state], ['delivered', 'waiting']);
  const file = join(f.dir, 'profiles', 'local', 'jobs', last.id, 'question.json');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).budget, 0.5);
});

for (const [what, former] of [
  ['that an earlier release began goes on to its last step', true],
  ['taken step by step stays there', false],
])
  test(`After an answer, a bundle ${what}`, (t) => {
    const f = start(t, 'ask');
    const [first, last] = f.bundle('--flow', 'guided');
    assert.equal(f.cli('go', first.id).state, 'waiting');
    // That release left no mark of the steps it went on with.
    if (former) rmSync(join(f.dir, 'profiles', 'local', 'jobs', last.id, 'steps.json'));
    const { rev } = f.cli('answer', first.id, '1');
    // As an answer given in a conversation launches it.
    f.run('bundle', last.id, '--start', '--from', first.id, '--expected-rev', String(rev));
    assert.equal(f.get(first.id).state, 'delivered');
    assert.equal(f.get(last.id).attempts, former ? 1 : 0);
  });

test('Two places take two tickets at a time, and the third one follows', async (t) => {
  const f = start(t, 'report');
  f.rule();
  f.cli('admin', 'update-project', 'demo', '--parallel', '2');
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const topics = ['One', 'Two', 'Three'];
  const ids = topics.map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
  for (const id of ids) f.cli('launch', id);
  const run = f.service();
  const all = () => ids.every((id) => f.get(id).state === 'delivered');
  await until(all, 'the three tickets', 40000);
  assert.equal(run.log().match(/Started R-/g).length, 3);
});

test('Someone who turns the list on is told what still holds it back', async (t) => {
  const f = start(t, 'wait');
  const init = (...args) => f.cli('init', '--project', 'demo', ...args)[0].mode;
  const list = () => f.run('status', '--plan').stdout;
  assert.equal(init(), 'human approval');
  f.rule();
  assert.equal(init('--check', '', '--regression', ''), 'set a check command');
  init('--auto-start', '--day-budget', '2', '--budget', '2');
  // What comes next for a saved ticket is its turn.
  const saved = f.run('ticket', 'Next', '--criteria', 'Return 42', '--scope', 'answer.cjs').stdout;
  const [, id] = saved.match(/^Start in its turn with claude-relais launch (R-\w+)$/m);
  f.cli('launch', id);
  const run = f.service();
  await until(() => /Service ready/.test(run.log()), 'the service');
  const missing = 'No project checks configured. Use init with --check or --regression.';
  assert.deepEqual(turns(f.cli('status', '--plan')), [[id, 'waits', missing]]);
  const way = `demo has no check, so no change starts there. To set one: claude-relais init '${f.cwd}' --check 'npm test'`;
  const service = f.run('service', 'status').stdout;
  assert.match(service, /^demo · .* · no check set · /m);
  for (const text of [service, list()]) assert.ok(text.split('\n').includes(way), text);
  assert.match(list(), /Spent today: 0\.00\/2\.00 USD/);
  // No launch has failed for it, so nothing waits once it is set.
  assert.equal(init('--check', 'node --check answer.cjs'), 'approved by its checks');
  await until(() => /places taken: 1\/1/.test(list()), 'its agent');
  assert.doesNotMatch(run.log(), /refused/);
  assert.doesNotMatch(list(), /has no check/);
  assert.match(list(), /What runs here may still cost all that is left for today/);
  // With a single place, no more could run at once.
  assert.doesNotMatch(list(), /To fill every place/);
  f.cli('admin', 'update-project', 'demo', '--parallel', '2');
  const room = 'To fill every place: claude-relais init --day-budget 4, or --budget 1 for each ticket';
  assert.ok(list().split('\n').includes(room), list());
  f.cli('stop', id);
});

test('The list says when what follows a delivery waits for a person', (t) => {
  const f = start(t);
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '20');
  const said = () => {
    const lines = f.run('status', '--plan').stdout.split('\n');
    return lines.filter((line) => /^(Each delivery|What passes)/.test(line));
  };
  const first = f.draft('--topic', 'One').id;
  const next = f.draft('--topic', 'Two', '--depends', first).id;
  f.cli('launch', first);
  assert.deepEqual(said(), []);
  f.cli('launch', next);
  const held = 'Each delivery waits for an approval, and the tickets that follow it wait too.';
  const way = 'claude-relais admin update-project demo --approval checks';
  assert.deepEqual(said(), [`${held} To let the checks approve, an administrator types: ${way}`]);
  f.rule();
  const [line, ...more] = said();
  assert.match(line, /^What passes its checks is delivered without waiting for anyone/);
  assert.deepEqual(more, []);
});

test('Two launches that follow each other do not share the same money of the day', async (t) => {
  const f = start(t, 'report');
  f.rule();
  f.cli('admin', 'update-project', 'demo', '--parallel', '2');
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '2', '--budget', '2');
  const ids = ['One', 'Two'].map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
  for (const id of ids) f.cli('launch', id);
  const run = f.service();
  const all = () => ids.every((id) => f.get(id).state === 'delivered');
  await until(all, 'both tickets', 40000);
  // The second one waited for what the first one left, and not for tomorrow.
  const grants = ids.map((id) => f.grants()[id].usd);
  assert.equal(grants.filter((usd) => usd === 2).length, 1, String(grants));
  assert.match(run.log(), /What runs here may still cost all that is left for today/);
  assert.doesNotMatch(run.log(), /budget of the day/);
  assert.match(f.run('status', '--plan').stdout, /Spent today: 0\.04\/2\.00 USD/);
});

test('A ticket taken up again that then fails for another reason waits for a person', async (t) => {
  const f = start(t, 'report-gone');
  f.rule();
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const { id } = f.draft('--proof', 'report');
  f.cli('launch', id);
  const run = f.service();
  const incidents = () => f.said(id).filter((s) => s.startsWith('incident')).length;
  await until(() => incidents() === 2, 'the outage, then the failure', 40000);
  // Launched again for nothing, it would have failed again by then.
  await pause(4000);
  assert.deepEqual([incidents(), f.get(id).state], [2, 'paused']);
  assert.equal(run.log().match(/Resumed R-/g).length, 1);
});

test('The service stops at the budget of the day and says so once', async (t) => {
  const f = start(t);
  f.rule();
  // Under a quarter of what a ticket may cost, the next one would stop halfway.
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '0.025', '--budget', '2');
  const first = f.draft('--topic', 'One');
  f.cli('launch', first.id);
  const run = f.service();
  await until(() => f.get(first.id).state === 'delivered', 'a first ticket');
  const second = f.draft('--proof', 'report', '--topic', 'Two');
  f.cli('launch', second.id);
  await until(() => /budget of the day/.test(run.log()), 'the limit of the day');
  f.draft('--topic', 'Three');
  await pause(600);
  assert.equal(f.get(second.id).state, 'open');
  assert.equal(run.log().match(/budget of the day/g).length, 1);
});

// The turn of each ticket, as a person reads it.
const turns = (data) => data.plans[0].tickets.map((row) => [row.id, row.turn, row.why]);

test('The list says whose turn it is, and what each of the others waits for', (t) => {
  const f = start(t);
  const ticket = (topic, priority, ...args) =>
    f.draft('--topic', topic, '--priority', priority, ...args).id;
  const base = ticket('Base', '3');
  const urgent = ticket('Urgent', '1', '--depends', base);
  const other = ticket('Other', '2');
  const idle = ticket('Idle', '2');
  const order = [
    // What an urgent ticket needs is as urgent as the ticket itself.
    [base, 'next', ''],
    [other, 'waits', 'same files, after ' + base],
    [urgent, 'waits', 'after ' + base],
    [idle, 'waits', 'not launched'],
  ];
  const asked = f.cli('launch', base, urgent, other);
  assert.deepEqual([asked.tickets.length, asked.refused, turns(asked)], [3, [], order]);
  assert.deepEqual(turns(f.cli('status', '--plan')), order);
  const text = f.run('status', '--plan').stdout;
  assert.match(text, /^demo · places taken: 0\/1\nNothing starts them automatically on this device/);
  assert.match(text, new RegExp(`^ {2}${base} · Next · Expected result$`, 'm'));
  const french = f.run('status', '--plan', '--lang', 'fr').stdout;
  assert.match(french, new RegExp(`${other} · Attend · mêmes fichiers, après ${base} · `));
  // Asked for all at once, or no more, or for one subject only.
  const all = (...args) => f.cli('launch', '--all', ...args).tickets.map((row) => row.id);
  assert.deepEqual(all(), [idle]);
  assert.match(f.run('launch', '--all').stderr, /No ticket of yours to change/);
  assert.deepEqual(all('--off').sort(), [base, urgent, other, idle].sort());
  assert.deepEqual(all('--topic', 'Other'), [other]);
  // Nothing works on it yet: to stop it is to withdraw its start.
  assert.equal(f.cli('stop', other).started, false);
  assert.match(f.run('go').stderr, /No started ticket is ready/);
  f.cli('launch', urgent);
  assert.match(f.run('go').stderr, new RegExp(`First in line: ${urgent} · after ${base}`));
  // Named, a ticket starts all the same.
  assert.equal(f.cli('go', base).state, 'approval');
});

test('A launch refused before any work says why, and is tried again by itself', async (t) => {
  const f = start(t);
  f.remote();
  f.rule();
  f.env.RELAIS_TEST_RETRY_MS = '1500';
  f.cli('init', '--project', 'demo', '--merge', 'push', '--auto-start', '--day-budget', '50');
  const { id } = f.draft();
  f.cli('launch', id);
  // The remote is away when its turn comes.
  const [origin, away] = ['origin.git', 'away.git'].map((name) => join(f.tmp, name));
  renameSync(origin, away);
  const run = f.service();
  const reason = /refused · .*does not appear to be a git repository/;
  await until(() => reason.test(run.log()), 'the reason');
  await until(() => reason.test(turns(f.cli('status', '--plan'))[0][2]), 'the reason in the list');
  // Nobody took it, and nothing is said to have failed.
  assert.deepEqual([f.get(id).state, f.get(id).attempts], ['open', 0]);
  renameSync(away, origin);
  await until(() => f.get(id).state === 'delivered', 'the next try', 40000);
  assert.equal(f.said(id).filter((s) => s.startsWith('incident')).length, 0);
});

test('A launch that the disk has no room for waits before the next one', async (t) => {
  const f = start(t);
  f.rule();
  f.env.RELAIS_TEST_RETRY_MS = '3000';
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const { id } = f.draft();
  f.cli('launch', id);
  f.cli('status', '--plan');
  // It fills up once its process is there: neither of them can say so.
  const db = new DatabaseSync(join(f.dir, 'runtime.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  const full = ['slots', 'starting'];
  for (const table of full)
    db.exec(
      `CREATE TRIGGER full_${table} BEFORE INSERT ON ${table}
       BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END`,
    );
  const run = f.service();
  const launches = () => ended(f, id, 'disk is full');
  const first = await until(launches, () => 'the first launch · ' + run.log());
  await pause(2000);
  assert.equal(launches(), first, run.log());
  for (const table of full) db.exec('DROP TRIGGER full_' + table);
  db.close();
  await until(
    () => f.get(id).state === 'delivered',
    () => 'the next one · ' + run.log(),
  );
});

test('A cut ticket whose launch is refused before any work is tried again too', async (t) => {
  const f = start(t, 'report-quota');
  f.remote();
  f.rule();
  f.env.RELAIS_TEST_RETRY_MS = '1500';
  f.cli('init', '--project', 'demo', '--merge', 'push', '--auto-start', '--day-budget', '50');
  const { id } = f.draft('--proof', 'report');
  f.cli('launch', id);
  const run = f.service();
  await until(() => f.get(id).state === 'paused', 'the cut', 40000);
  // The quota is back before the network is.
  const [origin, away] = ['origin.git', 'away.git'].map((name) => join(f.tmp, name));
  renameSync(origin, away);
  await until(() => /refused · .*does not appear to be/.test(run.log()), 'the reason');
  await until(() => /refused · /.test(turns(f.cli('status', '--plan'))[0][2]), 'the reason in the list');
  renameSync(away, origin);
  await until(() => f.get(id).state === 'delivered', 'the next try', 40000);
});

// The Git host of a project wants a key, which this machine may lose: for all
// that it asks, or for what it sends alone.
const UNSIGNED = 'Permission denied (publickey)';
const guarded = (f) => {
  const ssh = join(f.tmp, 'ssh'),
    lost = ssh + '.lost';
  const lines = [
    '#!/bin/sh',
    `case "$2" in "$(cat '${lost}' 2>/dev/null || echo nothing)"*)`,
    `  echo 'git@forge.invalid: ${UNSIGNED}.' >&2`,
    '  exit 255 ;;',
    'esac',
    'exec sh -c "$2"',
  ];
  writeFileSync(ssh, lines.join('\n') + '\n', { mode: 0o755 });
  f.git('config', 'core.sshCommand', ssh);
  f.git('config', 'ssh.variant', 'simple');
  f.git('remote', 'set-url', 'origin', 'git@forge.invalid:' + f.git('remote', 'get-url', 'origin'));
  return { lose: (what = 'git-') => writeFileSync(lost, what), find: () => rmSync(lost) };
};
// How many times the launches of a ticket have ended on these words.
const ended = (f, id, words) => {
  const log = join(marker(f, id), '..', 'launcher.log');
  return existsSync(log) ? readFileSync(log, 'utf8').split(words).length - 1 : 0;
};
// How many times the thread of a ticket has such an event.
const times = (f, id, event) => f.said(id).filter((line) => line.startsWith(event + ' ')).length;
// Another project of this machine, with the same files.
const another = (f, name) => {
  const there = join(f.tmp, name);
  f.git('clone', '-q', f.cwd, there);
  return (...args) => {
    const options = { cwd: there, env: f.env, encoding: 'utf8' };
    return JSON.parse(execFileSync(bin, [...args, '--json'], options));
  };
};

test('A host that wants a sign-in holds every start, and each ticket keeps its turn', async (t) => {
  const f = start(t, 'apart');
  f.remote();
  const keys = guarded(f);
  f.rule();
  f.env.RELAIS_TEST_RETRY_MS = '1500';
  const [began, gate] = ['began', 'gate'].map((name) => join(f.tmp, name));
  writeFileSync(gate, '');
  const check = `: > '${began}'; while [ -e '${gate}' ]; do sleep 0.1; done`;
  const auto = ['--merge', 'push', '--auto-start', '--day-budget', '50', '--trusted', '--accept'];
  const checks = ['--check', 'node --check answer.cjs', '--regression', check];
  f.cli('init', '--project', 'demo', ...checks, ...auto);
  const ids = [1, 2, 3, 4].map((n) => {
    const wants = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`];
    return f.cli('ticket', 'Note ' + n, ...wants).id;
  });
  for (const id of ids) f.cli('launch', id);
  const run = f.service();
  await until(
    () => existsSync(began),
    () => 'the checks of the first one · ' + run.log(),
  );
  // The machine stops there, and starts again with nobody signed in.
  const [first, ...others] = ids;
  keys.lose();
  process.kill(JSON.parse(readFileSync(marker(f, first), 'utf8')).pid, 'SIGKILL');
  rmSync(gate);
  const tries = (id) => ended(f, id, UNSIGNED);
  await until(
    () => tries(first) > 1,
    () => 'two starts for nothing · ' + run.log(),
  );
  const tried = others.filter(tries);
  keys.find();
  const done = () => ids.filter((id) => f.get(id).state === 'delivered');
  await until(
    () => done().length,
    () => 'a delivery · ' + run.log(),
    40000,
  );
  assert.deepEqual([tried, done()], [[], [first]]);
  await until(
    () => done().length === ids.length,
    () => 'the others · ' + run.log(),
    60000,
  );
});

for (const left of ['empty', 'nowhere'])
  test(`Files that a power cut leaves ${left} hold nothing back`, async (t) => {
    const f = start(t);
    f.rule();
    const check = `${gated(f.tmp)}; node --check answer.cjs`;
    const auto = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
    f.cli('init', '--project', 'demo', '--regression', check, ...auto);
    const { id } = f.draft();
    f.cli('launch', id);
    const first = f.service();
    await until(
      () => existsSync(join(f.tmp, 'began')),
      () => 'the checks · ' + first.log(),
    );
    // The power goes there, before what was last written is on the disk.
    const job = join(marker(f, id), '..');
    const { pid } = JSON.parse(readFileSync(marker(f, id), 'utf8'));
    first.child.kill('SIGKILL');
    process.kill(pid, 'SIGKILL');
    const own = ['running', 'refused', 'outage'].map((name) => join(job, name + '.json'));
    const all = ['service', 'outage'].map((name) => join(f.dir, 'profiles', 'local', name + '.json'));
    for (const file of [...own, ...all])
      left === 'empty' ? writeFileSync(file, '') : rmSync(file, { force: true });
    writeFileSync(join(f.tmp, 'gate'), '');
    const run = f.service();
    await until(
      () => f.get(id).state === 'delivered',
      () => 'its end · ' + run.log(),
    );
    assert.deepEqual(f.roles(id), ['worker']);
  });

// What a power cut leaves of the files written in the half minute before it:
// their names.
const emptied = (path) => {
  for (const file of readdirSync(path, { recursive: true, withFileTypes: true }))
    if (file.isFile()) writeFileSync(join(file.parentPath, file.name), '');
};
for (const [stage, mode] of [
  ['as it starts begins again', 'wait'],
  ['during its checks goes on without another session', 'normal'],
])
  test(`A ticket that loses its power ${stage}`, async (t) => {
    const f = start(t, mode);
    f.rule();
    const check = `${gated(f.tmp)}; node --check answer.cjs`;
    const auto = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
    f.cli('init', '--project', 'demo', '--regression', check, ...auto);
    const { id } = f.draft();
    f.cli('launch', id);
    const first = f.service();
    if (mode === 'wait') await waitForEdit(f.git, id);
    else
      await until(
        () => existsSync(join(f.tmp, 'began')),
        () => 'the checks · ' + first.log(),
      );
    const job = join(marker(f, id), '..');
    const { pid } = JSON.parse(readFileSync(marker(f, id), 'utf8'));
    first.child.kill('SIGKILL');
    process.kill(pid, 'SIGKILL');
    const record = readFileSync(join(job, 'work.json'));
    for (const folder of [job, JSON.parse(record).path, join(f.cwd, '.git', 'worktrees')])
      emptied(folder);
    if (mode === 'wait') {
      // Its branch had just been made too. The next session does not wait.
      writeFileSync(join(f.cwd, '.git', 'refs', 'heads', 'relais', 'demo', id), '');
      writeFileSync(join(f.cwd, 'mode.txt'), 'normal');
      f.git('-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qam', 'Mode');
    } else writeFileSync(join(job, 'work.json'), record);
    writeFileSync(join(f.tmp, 'gate'), '');
    const run = f.service();
    await until(
      () => f.get(id).state === 'delivered',
      () => 'its end · ' + run.log() + f.said(id).join('\n'),
    );
    assert.equal(f.git('show', `${f.get(id).evidence.sha}:answer.cjs`), 'module.exports = 42');
    // What was left there is set aside, not deleted.
    assert.equal(f.launches(id, 'tree-').length, 1);
    if (mode === 'wait') return;
    // No session since: the list of the first one went with the rest.
    assert.deepEqual(f.roles(id), []);
    assert.ok(f.said(id).some((s) => s.includes('worktree made again from its last commit')));
  });

test('A ticket cut with its machine names what it lost and goes on in another session', async (t) => {
  const f = start(t, 'ask');
  f.rule();
  const { id, state } = f.draft('--start');
  assert.equal(state, 'waiting');
  // The answer goes to the session that asked.
  const [, go] = await held(f, 'worker', (...args) => {
    f.cli('answer', id, 'Choice forty-two', ...args);
    return { id };
  });
  assert.ok(!told(f).includes('Return 42'), told(f));
  const mark = JSON.parse(readFileSync(marker(f, id), 'utf8'));
  process.kill(mark.pid, 'SIGKILL');
  writeFileSync(marker(f, id), JSON.stringify({ ...mark, boot: 'before' }));
  const { path } = JSON.parse(readFileSync(join(marker(f, id), '..', 'work.json'), 'utf8'));
  writeFileSync(join(path, 'answer.cjs'), '');
  go();
  f.cli('recover', id);
  const incident = f.said(id).find((s) => s.startsWith('incident'));
  assert.ok(incident.includes('Files found empty or cut short, put back · answer.cjs'), incident);
  assert.equal(readFileSync(join(path, 'answer.cjs'), 'utf8'), 'module.exports = 40\n');
  assert.equal(f.cli('go', id).state, 'delivered');
  // The one that was resumed would count on what it had written.
  assert.ok(told(f).includes('Return 42'), told(f));
});

test('Tests that a power cut emptied before their commit go to another session, not to the delivery', async (t) => {
  const f = start(t, 'test-data');
  f.rule();
  const check = `${gated(f.tmp)}; node --check answer.cjs`;
  const auto = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
  f.cli('init', '--project', 'demo', '--regression', check, ...auto);
  const { id } = f.draft('--scope', 'test');
  f.cli('launch', id);
  const first = f.service();
  await until(
    () => existsSync(join(f.tmp, 'began')),
    () => 'the checks · ' + first.log(),
  );
  const mark = JSON.parse(readFileSync(marker(f, id), 'utf8'));
  first.child.kill('SIGKILL');
  process.kill(mark.pid, 'SIGKILL');
  // The session has handed its work in, and the disk does not have it yet. No
  // check fails on an empty test.
  const file = join(marker(f, id), '..', 'work.json');
  const record = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(record.handed.sha);
  delete record.handed.sha;
  writeFileSync(file, JSON.stringify(record));
  f.git('-C', record.path, 'reset', '-q', '--soft', 'HEAD~1');
  emptied(join(record.path, 'test'));
  writeFileSync(marker(f, id), JSON.stringify({ ...mark, boot: 'before' }));
  writeFileSync(join(f.tmp, 'gate'), '');
  const run = f.service();
  await until(
    () => f.get(id).state === 'delivered',
    () => 'its end · ' + run.log() + f.said(id).join('\n'),
  );
  const said = f.said(id).join('\n');
  assert.equal(f.git('show', `${f.get(id).evidence.sha}:test/values.json`), '[42]', said);
  assert.deepEqual(f.roles(id), ['worker', 'worker']);
  assert.ok(said.includes('put back · test/answer.test.cjs'), said);
});

test('Work that a session had put in a commit just before a power cut goes on from its files', async (t) => {
  const f = start(t, 'wait');
  f.rule();
  const auto = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
  f.cli('init', '--project', 'demo', '--regression', 'node --check answer.cjs', ...auto);
  const { id } = f.draft('--scope', 'answer.cjs,notes.txt');
  f.cli('launch', id);
  const first = f.service();
  await waitForEdit(f.git, id);
  const mark = JSON.parse(readFileSync(marker(f, id), 'utf8'));
  first.child.kill('SIGKILL');
  process.kill(mark.pid, 'SIGKILL');
  writeFileSync(marker(f, id), JSON.stringify({ ...mark, boot: 'before' }));
  // Git names that commit before the disk has it, and the branch itself may not
  // be there either.
  const { path } = JSON.parse(readFileSync(join(marker(f, id), '..', 'work.json'), 'utf8'));
  writeFileSync(join(path, 'notes.txt'), 'Found so far\n');
  f.git('-C', path, 'add', '.');
  f.git('-C', path, '-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qm', 'Notes');
  const commit = f.git('-C', path, 'rev-parse', 'HEAD');
  const git = join(f.cwd, '.git');
  const object = join(git, 'objects', commit.slice(0, 2), commit.slice(2));
  rmSync(object);
  writeFileSync(object, Buffer.alloc(180));
  writeFileSync(join(git, 'refs', 'heads', 'relais', 'demo', id), Buffer.alloc(41));
  writeFileSync(join(f.cwd, 'mode.txt'), 'normal');
  f.git('-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qam', 'Mode');
  const run = f.service();
  await until(
    () => f.get(id).state === 'delivered',
    () => 'its end · ' + run.log() + f.said(id).join('\n'),
  );
  const said = f.said(id).join('\n');
  const held = (file) => f.git('show', `${f.get(id).evidence.sha}:${file}`);
  assert.deepEqual([held('answer.cjs'), held('notes.txt')], ['module.exports = 42', 'Found so far']);
  assert.ok(said.includes('taken back to its last whole commit'), said);
});

test('A ticket that a person stops first after a power cut is repaired all the same, and waits for them', async (t) => {
  const f = start(t, 'wait');
  f.rule();
  const auto = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
  f.cli('init', '--project', 'demo', '--regression', 'node --check answer.cjs', ...auto);
  const { id } = f.draft();
  f.cli('launch', id);
  const first = f.service();
  await waitForEdit(f.git, id);
  const job = () => JSON.parse(readFileSync(marker(f, id), 'utf8'));
  // Its job crashes, and goes on by itself in the same session.
  const { pid } = job();
  process.kill(pid, 'SIGKILL');
  await until(
    () =>
      existsSync(marker(f, id)) &&
      ![pid, undefined].includes(job().pid) &&
      f.get(id).state === 'working',
    () => 'its next job · ' + first.log(),
    40000,
  );
  const mark = job();
  first.child.kill('SIGKILL');
  process.kill(mark.pid, 'SIGKILL');
  writeFileSync(marker(f, id), JSON.stringify({ ...mark, boot: 'before' }));
  const { path } = JSON.parse(readFileSync(join(marker(f, id), '..', 'work.json'), 'utf8'));
  writeFileSync(join(path, 'answer.cjs'), '');
  // Nothing can be saved beside this file.
  writeFileSync(join(path, '.env'), 'KEY=1\n');
  const { state, point } = f.cli('stop', id, '--reason', 'Not today');
  assert.equal(state, 'paused');
  assert.match(point.text, /put back · answer\.cjs\n.*sensitive file/);
  // As the crash had saved it.
  assert.equal(readFileSync(join(path, 'answer.cjs'), 'utf8'), 'module.exports = 41\n');
  const said = () => f.said(id).join('\n');
  assert.ok(said().includes('Not today'), said());
  const run = f.service();
  await pause(3000);
  assert.equal(f.get(id).state, 'paused', run.log());
});

test('What a ticket that is cut goes on from is on the disk before its claim, before its checks and at the end', (t) => {
  const f = start(t);
  f.rule();
  // Someone commits to the base during the first checks.
  const moved = `[ -e moved.txt ] || { : > moved.txt; git add moved.txt; git -c user.name=C -c user.email=c@localhost commit -qm Theirs; }`;
  const check = `(cd '${f.cwd}'; ${moved}); node --check answer.cjs`;
  const disk = join(f.tmp, 'disk');
  f.env.RELAIS_TEST_DISK = disk;
  f.cli('init', '--project', 'demo', '--regression', check, '--trusted', '--accept');
  const { id, state } = f.draft('--start');
  assert.equal(state, 'delivered');
  const log = readFileSync(disk, 'utf8').trim();
  const lines = log.split('\n').map((line) => JSON.parse(line));
  const [job, branch] = [join(marker(f, id), '..'), 'refs/heads/relais/demo/integration'];
  // Settings and the record of a ticket are there before they take their name.
  const done = lines.filter((line) => line.done).map(({ data }) => data);
  const [profile, whole] = [join(job, '..', '..'), new Set(done)];
  for (const file of ['projects.json', 'recipes/demo.json', `jobs/${id}/work.json`])
    assert.ok(whole.has(join(profile, file)), file + ' · ' + log);
  const all = lines.filter(({ paths }) => paths);
  // The branch that receives the work is there before the store says so, and no
  // other one with it.
  const ticket = [job, f.cwd];
  const wanted = [...Array(4).fill(ticket), [join(f.cwd, '.git', branch)], ticket];
  assert.deepEqual(
    all.map(({ paths }) => paths),
    wanted,
    log,
  );
  const { events } = f.cli('show', id);
  const when = (action) => events.find((e) => e.action === action).at;
  const [first, commit, merge, again, landing, last] = all.map(({ at }) => at);
  const begun = [first, when('claim'), commit];
  const order = [...begun, when('refresh'), merge, again, landing, when('land'), last];
  assert.deepEqual(
    order,
    order.toSorted((a, b) => a - b),
    log,
  );
});

test('The projects of a machine share its places in the order of their tickets', async (t) => {
  const f = start(t, 'report');
  f.cli('tune', '--max-runs', '1');
  // It comes last in the alphabet.
  const late = another(f, 'zeta');
  const ticket = ['ticket', 'Read it', '--criteria', 'Say what it does', '--proof', 'report'];
  const asked = [];
  for (const [cli, project, priority] of [
    [f.cli, 'demo', '2'],
    [late, 'zeta', '1'],
  ]) {
    const check = ['--check', 'node --check answer.cjs', '--trusted', '--accept'];
    cli('init', '--project', project, ...check, '--auto-start', '--day-budget', '50');
    cli('admin', 'update-project', project, '--approval', 'checks');
    const { id } = cli(...ticket, '--priority', priority);
    cli('launch', id);
    asked.push(id);
  }
  const run = f.service();
  const done = () => asked.filter((id) => f.get(id).state === 'delivered');
  await until(
    () => done().length === 2,
    () => 'both reports · ' + run.log(),
    40000,
  );
  const started = [...run.log().matchAll(/Started (R-[A-F0-9]{10})/g)].map(([, id]) => id);
  assert.deepEqual(started, asked.reverse());
});

test('A limit set while the service runs is followed at once, however low', async (t) => {
  const f = start(t);
  f.rule();
  const { id } = f.draft();
  f.cli('launch', id);
  const run = f.service();
  await until(() => /Service ready/.test(run.log()), 'the service');
  await pause(1500);
  assert.equal(f.get(id).state, 'open');
  // A day with less than a ticket usually may cost is the limit of each.
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '1');
  await until(() => f.get(id).state === 'delivered', 'the delivery');
  assert.equal(f.grants()[id].usd, 1);
});

test('A job that dies during its checks goes on from there, without another session', async (t) => {
  const f = start(t);
  f.rule();
  const [began, gate] = ['began', 'gate'].map((name) => join(f.tmp, name));
  writeFileSync(gate, '');
  const check = `: > '${began}'; while [ -e '${gate}' ]; do sleep 0.1; done; node --check answer.cjs`;
  const auto = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
  f.cli('init', '--project', 'demo', '--regression', check, ...auto);
  const { id } = f.draft();
  f.cli('launch', id);
  const run = f.service();
  await until(() => existsSync(began), 'the checks');
  const job = join(f.dir, 'profiles', 'local', 'jobs', id, 'running.json');
  process.kill(JSON.parse(readFileSync(job, 'utf8')).pid, 'SIGKILL');
  rmSync(gate);
  await until(() => f.get(id).state === 'delivered', 'the delivery', 40000);
  assert.deepEqual(f.roles(id), ['worker']);
  assert.match(run.log(), new RegExp('Resumed ' + id));
});

// A ticket whose job died during its checks, once its session had ended.
const died = async (f, args = [], ...named) => {
  const [began, gate] = ['began', 'gate'].map((name) => join(f.tmp, name));
  writeFileSync(gate, '');
  const check = `: > '${began}'; while [ -e '${gate}' ]; do sleep 0.1; done; node --check answer.cjs`;
  f.cli('init', '--project', 'demo', '--regression', check, ...args, '--trusted', '--accept');
  const { id } = f.draft('--start', '--background', ...named);
  await until(() => existsSync(began), 'the checks');
  const job = join(f.dir, 'profiles', 'local', 'jobs', id, 'running.json');
  process.kill(JSON.parse(readFileSync(job, 'utf8')).pid, 'SIGKILL');
  rmSync(gate);
  return id;
};

// A ticket whose agent has done its work, in this role, and does not end before
// the test lets it.
const held = async (f, role, launch = f.draft) => {
  const gate = join(f.tmp, 'agent');
  Object.assign(f.env, { FAKE_CLAUDE_GATE: gate, FAKE_CLAUDE_RECORD: join(f.tmp, 'seen') });
  writeFileSync(`${gate}.${role}`, '');
  const { id } = launch('--start', '--background');
  await until(() => existsSync(`${gate}.${role}.open`), 'the ' + role);
  return [id, () => rmSync(`${gate}.${role}`)];
};
// What the last session that worked on a ticket was told first.
const told = (f) => JSON.parse(readFileSync(join(f.tmp, 'seen.worker.json'), 'utf8')).opening;
const marker = (f, id) => join(f.dir, 'profiles', 'local', 'jobs', id, 'running.json');
// Whether its process only waits for the host of its request.
const waits = (f, id) =>
  existsSync(marker(f, id)) && JSON.parse(readFileSync(marker(f, id), 'utf8')).idle === true;

test('A job that is killed once what launched it has ended frees its ticket all the same', async (t) => {
  const f = start(t);
  f.env.RELAIS_TEST_MINUTE_MS = '200';
  const [id] = await held(f, 'worker');
  const run = f.service();
  await until(() => run.log().includes('Service ready'), 'the service');
  // Its first looks are over.
  await pause(1500);
  process.kill(JSON.parse(readFileSync(marker(f, id), 'utf8')).pid, 'SIGKILL');
  await until(
    () => f.get(id).state === 'paused',
    () => 'the free ticket · ' + run.log(),
  );
  await until(() => run.log().includes('Interrupted, freed ' + id), 'its word');
});

const killed = async (f, id) => {
  const { pid } = JSON.parse(readFileSync(marker(f, id), 'utf8'));
  process.kill(pid, 'SIGKILL');
  await until(() => over(pid), 'the end of its job');
};
// What a job that died has left: another branch, with its own mark or without, a
// file that no commit takes, or no trace of its worktree.
for (const [word, left, why] of [
  ['recover', 'a branch', /Process stopped\..*\nWork branch changed/],
  ['stop', 'a branch', /Process stopped\..*\nWork branch changed/],
  ['stop', 'a branch and no mark', /Process stopped\..*\nWork branch changed/],
  ['stop', 'a key', /Process stopped\..*\nPotentially sensitive file/],
  ['stop', 'nothing', /Process stopped\./],
])
  test(`A ticket whose worktree resists is freed all the same, and says why · ${word}, ${left}`, async (t) => {
    const f = start(t);
    const [id] = await held(f, 'worker');
    await killed(f, id);
    const record = join(marker(f, id), '..', 'work.json');
    const { path } = JSON.parse(readFileSync(record, 'utf8'));
    if (left.startsWith('a branch')) f.git('-C', path, 'checkout', '-q', '-b', 'elsewhere');
    if (left.endsWith('no mark')) rmSync(marker(f, id));
    if (left === 'a key') writeFileSync(join(path, 'server.pem'), 'Not for a commit\n');
    if (left === 'nothing') rmSync(record);
    assert.equal(f.cli(word, id).state, 'paused');
    assert.match(
      f.said(id).find((s) => s.startsWith('incident')),
      why,
    );
    assert.ok(!existsSync(marker(f, id)));
  });
test('A stop still holds for a ticket whose job has been found dead since', async (t) => {
  const f = start(t);
  const [id] = await held(f, 'worker');
  await killed(f, id);
  const { rev } = f.get(id);
  assert.equal(f.cli('recover', id).started, true);
  const { state, started } = f.cli('stop', id, '--expected-rev', String(rev));
  assert.deepEqual([state, started], ['paused', false]);
});
test('What a person asks of a ticket waits for the process that puts it right', async (t) => {
  const f = start(t);
  const [id] = await held(f, 'worker');
  await killed(f, id);
  const { rev } = f.get(id);
  const [began, over] = [join(f.tmp, 'began'), join(f.tmp, 'over')];
  const wait = `touch ${began}; for n in $(seq 300); do [ -e ${over} ] && exit; sleep 0.1; done`;
  const repair = spawn('flock', ['-o', join(marker(f, id), '..'), 'sh', '-c', wait]);
  t.after(() => repair.kill());
  await until(() => existsSync(began), 'the other process');
  // Nobody waits to read it.
  assert.equal(f.get(id).rev, rev);
  const stop = spawn(bin, ['stop', id, '--expected-rev', String(rev)], { cwd: f.cwd, env: f.env });
  const end = once(stop, 'exit');
  await pause(1000);
  assert.equal(f.get(id).state, 'working');
  writeFileSync(over, '');
  await end;
  assert.equal(f.get(id).state, 'paused');
});

test('A job that died is not forgotten while the store takes nothing', async (t) => {
  const f = start(t);
  const [id] = await held(f, 'worker');
  const run = f.service();
  await until(() => run.log().includes('Service ready'), 'the service');
  const db = new DatabaseSync(join(f.dir, 'profiles', 'local', 'store.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  db.exec(`CREATE TRIGGER full BEFORE UPDATE ON tickets
    BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END`);
  await killed(f, id);
  // What launched it would say so.
  writeFileSync(join(f.dir, 'capacity.changed'), '');
  await until(
    () => run.log().includes(id + ' · '),
    () => 'what stops it · ' + run.log(),
  );
  assert.equal(f.get(id).state, 'working');
  db.exec('DROP TRIGGER full');
  db.close();
  await until(
    () => f.get(id).state === 'paused',
    () => 'the free ticket · ' + run.log(),
  );
});

test('Notes added while an agent works reach its session, and nothing is done twice', async (t) => {
  for (const flow of ['plain', 'guided']) {
    const f = start(t);
    f.rule();
    f.cli('init', '--project', 'demo', '--flow', flow);
    const [id, go] = await held(f, 'worker');
    const picture = join(f.tmp, 'value.png');
    writeFileSync(picture, Buffer.from(PIXEL, 'base64'));
    f.cli('note', id, 'Use the constant of the config file');
    f.cli('note', id, 'Its value is on this picture', '--image', picture);
    // Nothing else can be changed meanwhile, and trying to stops no work.
    assert.match(f.run('edit', id, '--priority', '1').stderr, /unavailable/);
    go();
    await until(() => f.get(id).state === 'delivered', 'the delivery · ' + flow);
    const runs = f.cli('runs', id);
    assert.deepEqual(
      runs.map((r) => [r.role, r.resume]),
      [
        ['worker', false],
        ['worker', true],
      ],
    );
    assert.equal(runs[0].session, runs[1].session);
    assert.match(told(f), /[Aa]dded to the ticket since you last read it/);
    for (const part of [
      'Use the constant of the config file',
      'Its value is on this picture',
      '-value.png',
    ])
      assert.ok(told(f).includes(part), told(f));
    // One ticket counts both parts of the work.
    const { usage, attempts } = f.get(id);
    assert.deepEqual([usage.requests, attempts], [2, 1]);
    assert.ok(!f.said(id).some((s) => s.startsWith('incident')));
  }
});

test('A ticket that has stopped goes on once someone asks for it, or says why it cannot', async (t) => {
  const f = start(t);
  f.rule();
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const [id, free] = await held(f, 'worker');
  f.cli('stop', id);
  free();
  await until(() => !existsSync(marker(f, id)), 'the end of its job');
  // Too many checks have failed: it no longer goes on without a person.
  const file = join(f.dir, 'profiles', 'local', 'jobs', id, 'work.json');
  const work = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...work, checks: 8 }));
  // Nothing would tell whether its work is right.
  const checks = (check) => f.cli('init', '--project', 'demo', '--check', check, '--regression', check);
  checks('');
  const run = f.service();
  f.cli('launch', id);
  const left = /^Cannot go on as asked · No project checks configured/;
  await until(
    () => left.test(f.get(id).point.text),
    () => 'the reason · ' + run.log(),
  );
  assert.deepEqual([f.get(id).resumeRequested, f.get(id).attempts], [undefined, 1]);
  checks('node --check answer.cjs');
  f.cli('launch', id);
  await until(
    () => f.get(id).state === 'delivered',
    () => 'its turn · ' + run.log(),
    40000,
  );
  assert.deepEqual(f.roles(id), ['worker', 'worker']);
});

test('A question asked without knowing a note goes back to its session before anyone reads it', async (t) => {
  for (const [note, state] of [
    ['Choice forty-two', 'delivered'],
    ['Take your time', 'waiting'],
  ]) {
    const f = start(t, 'ask');
    f.rule();
    const [id, go] = await held(f, 'worker');
    f.cli('note', id, note);
    go();
    await until(() => f.get(id).state === state, note);
    assert.deepEqual(f.roles(id), ['worker', 'worker']);
    assert.ok(told(f).includes('Which value?') && told(f).includes(note), told(f));
    const asked = f.said(id).filter((s) => s.startsWith('ask · '));
    assert.equal(asked.length, state === 'waiting' ? 1 : 0);
  }
});

test('A note added during the checks reaches the session before the delivery', async (t) => {
  const f = start(t);
  f.rule();
  const [began, gate] = ['began', 'gate'].map((name) => join(f.tmp, name));
  writeFileSync(gate, '');
  const check = `echo once >> '${began}'; while [ -e '${gate}' ]; do sleep 0.1; done; node --check answer.cjs`;
  f.cli('init', '--project', 'demo', '--regression', check, '--trusted', '--accept');
  f.env.FAKE_CLAUDE_RECORD = join(f.tmp, 'seen');
  const { id } = f.draft('--start', '--background');
  await until(() => existsSync(began), 'the checks');
  f.cli('note', id, 'Also say why');
  rmSync(gate);
  await until(() => f.get(id).state === 'delivered', 'the delivery');
  assert.deepEqual(f.roles(id), ['worker', 'worker']);
  assert.ok(told(f).includes('Also say why'), told(f));
  // The session had nothing to change: its commit keeps the checks it passed.
  assert.equal(readFileSync(began, 'utf8'), 'once\n');
  assert.ok(!f.said(id).some((s) => s.startsWith('incident')));
});

test('A note added during the review reaches the session, unless a person reads the delivery', async (t) => {
  for (const [approval, ...asked] of [
    ['checks', '--sensitive', '*.cjs'],
    ['person', '--sensitive', '*.cjs'],
    // Nobody plans again what the change itself made sensitive.
    ['checks', '--review', 'always', '--flow', 'guided'],
  ]) {
    const f = start(t);
    if (approval === 'checks') f.rule();
    f.cli('init', '--project', 'demo', ...asked);
    const [id, go] = await held(f, 'review');
    f.cli('note', id, 'Also say why');
    go();
    const last = approval === 'checks' ? 'delivered' : 'approval';
    await until(() => f.get(id).state === last, 'the delivery · ' + approval + ' ' + asked);
    // What it hands in next is read again.
    const once = ['worker', 'review'];
    assert.deepEqual(f.roles(id), approval === 'checks' ? [...once, ...once] : once);
    assert.equal(told(f).includes('Also say why'), approval === 'checks');
    assert.equal(f.get(id).attempts, 1);
    assert.ok(!f.said(id).some((s) => s.startsWith('incident')));
  }
});

test('A note added during a one-request patch or its review opens a session', async (t) => {
  for (const [role, roles] of [
    ['patch', ['patch', 'worker', 'review']],
    ['review', ['patch', 'review', 'worker', 'review']],
  ]) {
    const f = start(t);
    f.rule();
    f.cli('init', '--project', 'demo', '--review', 'always');
    const quick = (...args) => f.cli('quick', 'Return 42', '--scope', 'answer.cjs', ...args);
    const [id, go] = await held(f, role, quick);
    f.cli('note', id, 'Also say why');
    go();
    await until(() => f.get(id).state === 'delivered', 'the delivery · ' + role);
    assert.deepEqual(f.roles(id), roles);
    assert.ok(told(f).includes('Also say why'), told(f));
  }
});

test('A note added to a step of a bundle during its review reaches its session, whoever approves', async (t) => {
  const f = start(t, 'series');
  const [first] = f.bundle('--review', 'always');
  const [id, go] = await held(f, 'review', (...args) => {
    f.cli('go', first.id, args.at(-1));
    return first;
  });
  f.cli('note', id, 'Also say why');
  go();
  await until(() => f.get(id).state === 'delivered', 'the first step');
  assert.deepEqual(f.roles(id), ['worker', 'review', 'worker', 'review']);
});

test('A note added while a delivery waits for its turn reaches the session', async (t) => {
  const f = start(t);
  f.cli('init', '--project', 'demo', '--auto-land');
  f.env.FAKE_CLAUDE_RECORD = join(f.tmp, 'seen');
  // Another ticket of the project is being delivered.
  const folder = join(f.dir, 'profiles', 'local', 'land');
  mkdirSync(folder, { mode: 0o700 });
  const other = new DatabaseSync(join(folder, 'demo.sqlite'));
  other.exec('BEGIN IMMEDIATE');
  const { id } = f.draft('--start', '--background');
  await until(() => f.get(id).state === 'landing', 'its turn');
  f.cli('note', id, 'Also say why');
  other.exec('COMMIT');
  other.close();
  await until(() => f.get(id).state === 'delivered', 'the delivery');
  assert.deepEqual(f.roles(id), ['worker', 'worker']);
  assert.ok(told(f).includes('Also say why'), told(f));
});

test('A note added to a review that stopped reaches the session before the next one', async (t) => {
  for (const [how, ...asked] of [
    ['stopped', '--sensitive', '*.cjs'],
    ['died', '--sensitive', '*.cjs'],
    // Nobody reads the plans there: the one it had still holds.
    ['stopped', '--review', 'always', '--flow', 'guided'],
  ]) {
    const f = start(t);
    f.rule();
    f.cli('init', '--project', 'demo', ...asked);
    const [id, go] = await held(f, 'review');
    if (how === 'stopped') f.cli('stop', id);
    else {
      process.kill(JSON.parse(readFileSync(marker(f, id), 'utf8')).pid, 'SIGKILL');
      await until(() => f.run('recover', id).status === 0, 'the ticket to be freed');
    }
    await until(() => f.get(id).state === 'paused' && !existsSync(marker(f, id)), 'the end of the job');
    go();
    assert.equal(f.get(id).point.step, 'review');
    const before = f.roles(id).length;
    f.cli('note', id, 'Also say why');
    assert.equal(f.cli('go', id).state, 'delivered');
    assert.ok(told(f).includes('Also say why'), told(f));
    // Only what its session hands in next is read again.
    assert.deepEqual(f.roles(id).slice(before), ['worker', 'review'], how + ' ' + asked);
  }
});

test('A note too long for a message says where the session reads it whole', async (t) => {
  const f = start(t);
  f.rule();
  const [id, go] = await held(f, 'worker');
  const end = 'Keep the name of the constant.';
  f.cli('note', id, 'One more detail. '.repeat(200) + end);
  go();
  await until(() => f.get(id).state === 'delivered', 'the delivery');
  const [, file] = /in full in the file (.+?): read it there/.exec(told(f)) ?? [];
  assert.ok(file && !told(f).includes(end), told(f));
  assert.ok(readFileSync(file, 'utf8').includes(end));
});

test('What a session already took into account does not come back with a note', async (t) => {
  const f = start(t, 'ask');
  f.rule();
  f.cli('init', '--project', 'demo', '--sensitive', '*.cjs');
  const { id, state } = f.draft('--start');
  assert.equal(state, 'waiting');
  f.cli('answer', id, 'Choice forty-two, for good');
  const [, go] = await held(f, 'review', (...args) => {
    f.cli('go', id, args.at(-1));
    return { id };
  });
  assert.ok(told(f).includes('for good'), told(f));
  f.cli('note', id, 'Say that Choice forty-two is final');
  go();
  await until(() => f.get(id).state === 'delivered', 'the delivery');
  assert.ok(told(f).includes('is final') && !told(f).includes('for good'), told(f));
  // Its closing message is the one that is kept.
  assert.match(told(f), /write your closing message in full/);
});

test('An answer that its session never heard is given to it again', (t) => {
  const f = start(t, 'ask');
  f.rule();
  const { id, state } = f.draft('--start');
  assert.equal(state, 'waiting');
  f.cli('answer', id, 'Choice forty-two');
  // Claude Code asks something before it opens the session, and nobody is there.
  Object.assign(f.env, { RELAIS_AUTO: '1', RELAIS_TEST_ANSWER_MS: '2000' });
  f.trust(false);
  f.run('go', id);
  const { state: cut, point } = f.get(id);
  assert.equal(cut, 'paused');
  assert.match(point.text, /^Claude Code asks something before it starts/);
  delete f.env.RELAIS_TEST_ANSWER_MS;
  f.trust(true);
  assert.equal(f.cli('go', id).state, 'delivered');
  assert.equal(new Set(f.cli('runs', id).map((r) => r.session)).size, 1);
});

test('A conflict its session has settled does not come back with a failed check', (t) => {
  const f = start(t, 'breaks');
  // It names what fails, as the session that repairs it expects.
  const suite = `const { existsSync, readFileSync } = require('fs');
const broken = existsSync('broken.txt') && readFileSync('broken.txt', 'utf8') === 'yes\\n';
if (broken) console.log('\\u2716 nothing else breaks (1ms)');
process.exit(broken ? 1 : 0);
`;
  writeFileSync(join(f.cwd, 'suite.cjs'), suite);
  f.git('add', '.');
  f.git('-c', 'user.name=Dev', '-c', 'user.email=dev@localhost', 'commit', '-qm', 'A suite');
  f.remote();
  f.rule();
  // Theirs lands during the first checks. The session that settles the conflict
  // breaks the suite once more, and commits its work as its project asks.
  const push = f.colleague('answer.cjs', 'module.exports = 41', 'echo Theirs > notes.txt');
  const check = push + ' && node suite.cjs';
  f.cli('init', '--project', 'demo', '--merge', 'push', '--regression', check, '--trusted', '--accept');
  Object.assign(f.env, {
    FAKE_CLAUDE_COMMIT: 'fix(answer): return 42',
    FAKE_CLAUDE_RECORD: join(f.tmp, 'seen'),
  });
  const { id, state } = f.draft('--start');
  assert.equal(state, 'delivered');
  assert.deepEqual(f.roles(id), ['worker', 'worker', 'worker', 'worker']);
  assert.match(told(f), /these fail with the change/);
  assert.doesNotMatch(told(f), /settle the conflicts/);
});

test('A conflict its session has settled does not come back with a note', async (t) => {
  const f = start(t);
  f.remote();
  f.rule();
  const gate = join(f.tmp, 'agent');
  // What lands during the checks does not merge alone. The session that settles
  // it is held.
  const push = f.colleague('answer.cjs', 'module.exports = 41', `: > '${gate}.worker'`);
  const check = push + ' && node --check answer.cjs';
  f.cli('init', '--project', 'demo', '--merge', 'push', '--regression', check, '--trusted', '--accept');
  Object.assign(f.env, { FAKE_CLAUDE_GATE: gate, FAKE_CLAUDE_RECORD: join(f.tmp, 'seen') });
  const { id } = f.draft('--start', '--background');
  await until(() => existsSync(gate + '.worker.open'), 'the conflict');
  assert.match(told(f), /settle the conflicts in answer\.cjs/);
  f.cli('note', id, 'Also say why');
  rmSync(gate + '.worker');
  await until(() => f.get(id).state === 'delivered', 'the delivery');
  assert.deepEqual(f.roles(id), ['worker', 'worker', 'worker']);
  assert.ok(told(f).includes('Also say why') && !/settle the conflicts/.test(told(f)), told(f));
});

test('A plan that the rule of the project accepts is followed at once', (t) => {
  const f = start(t);
  f.rule();
  f.cli('init', '--project', 'demo', '--flow', 'guided', '--sensitive', '*.cjs');
  const { id, state } = f.draft('--start');
  assert.deepEqual([state, f.roles(id)], ['delivered', ['plan', 'worker', 'review']]);
});

test('Work that its own change made sensitive is not planned again when its base moves', async (t) => {
  // A quick change has no plan at all.
  for (const role of ['worker', 'patch']) {
    const f = start(t);
    f.remote();
    f.rule();
    const asked = ['--flow', 'guided', '--review', 'always', '--merge', 'push', '--accept'];
    f.cli('init', '--project', 'demo', ...asked);
    const push = f.colleague('notes.txt', 'Theirs');
    const quick = (...args) => f.cli('quick', 'Return 42', '--scope', 'answer.cjs', ...args);
    const [id, go] = await held(f, 'review', role === 'patch' ? quick : f.draft);
    execFileSync('/bin/sh', ['-c', push]);
    go();
    await until(() => f.get(id).state === 'delivered', 'the delivery · ' + role);
    assert.deepEqual(f.roles(id), [role, 'review']);
  }
});

for (const command of ['land', 'recheck'])
  test(`Nor is it when a person approves: ${command} shows them the new commit`, (t) => {
    const f = start(t, 'spread');
    f.remote();
    f.cli('init', '--project', 'demo', '--flow', 'guided', '--merge', 'push', '--accept');
    const push = f.colleague('notes.txt', 'Theirs');
    const { id, evidence } = f.draft('--start');
    if (command === 'land') f.cli('approve', id, '--commit', evidence.sha);
    execFileSync('/bin/sh', ['-c', push]);
    const { state, point, evidence: now } = f.cli(command, id);
    assert.deepEqual([state, point.kind], ['approval', 'delivery']);
    assert.notEqual(now.sha, evidence.sha);
    assert.deepEqual(f.roles(id), ['worker', 'review']);
  });

for (const [how, rules, ...called] of [
  ['A ticket declared sensitive', [], '--high'],
  ['A ticket that names sensitive files', ['--sensitive', '*.cjs']],
])
  for (const command of ['land', 'recheck'])
    test(`${how} still needs a plan once its project wants one · ${command}`, (t) => {
      const f = start(t);
      const main = f.remote();
      f.cli('init', '--project', 'demo', '--merge', 'push', '--accept', ...rules);
      const push = f.colleague('notes.txt', 'Theirs');
      const { id, state, evidence } = f.draft(...called, '--start');
      assert.deepEqual([state, f.roles(id)], ['approval', ['worker', 'review']]);
      if (command === 'land') f.cli('approve', id, '--commit', evidence.sha);
      f.cli('tune', '--flow', 'guided');
      execFileSync('/bin/sh', ['-c', push]);
      const theirs = main();
      assert.notEqual(f.run(command, id).status, 0);
      assert.equal(f.said(id).filter((s) => s.startsWith('submit')).length, 1);
      assert.equal(main(), theirs);
    });

for (const [how, since] of [
  [
    'A plan that a person refused',
    (f, id) => {
      assert.equal(f.cli('go', id).point.kind, 'plan');
      f.cli('answer', id, 'Another way');
    },
  ],
  ['The plan of a ticket called sensitive since', (f, id) => f.cli('edit', id, '--high')],
])
  test(`${how} is not passed over by hand`, (t) => {
    const f = start(t);
    f.cli('init', '--project', 'demo', '--flow', 'guided', '--review', 'always');
    const { id, state } = f.cli('quick', 'Return 42', '--scope', 'answer.cjs', '--start');
    assert.equal(state, 'approval');
    f.cli('correct', id, 'Say why');
    since(f, id);
    f.cli('go', id, '--manual');
    assert.match(f.run('finish', id, 'Return 42').stderr, /Approve the plan before starting/);
  });

test('Work done by hand without a scope lands on a base that moved, its plan accepted again', (t) => {
  const f = start(t);
  f.remote();
  f.rule();
  f.cli('init', '--project', 'demo', '--flow', 'guided', '--merge', 'push', '--accept');
  const push = f.colleague('notes.txt', 'Theirs');
  const { id } = f.cli('ticket', 'Return 42', '--criteria', 'It returns 42');
  const { worktree } = f.cli('go', id, '--manual');
  f.cli('plan', id, 'Change the value');
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  const { state, evidence } = f.cli('finish', id, 'It returns 42');
  assert.equal(state, 'review');
  execFileSync('/bin/sh', ['-c', push]);
  const read = ['--manual', '--commit', evidence.sha, '--summary', 'Read'];
  assert.equal(f.cli('review', id, ...read).state, 'delivered');
});

test('A review that refuses such work sends it back to its session, not to a new plan', (t) => {
  const f = start(t, 'reject');
  f.rule();
  f.cli('init', '--project', 'demo', '--flow', 'guided', '--review', 'always');
  const { id, state } = f.draft('--start');
  assert.equal(state, 'paused');
  const runs = f.cli('runs', id);
  assert.deepEqual(
    runs.map((r) => [r.role, r.resume]),
    [
      ['worker', false],
      ['review', false],
      ['worker', true],
      ['review', false],
    ],
  );
  assert.equal(runs[0].session, runs[2].session);
});

test('What a review asks for has its failures repaired like the first work', (t) => {
  const f = start(t, 'tries');
  f.rule();
  const check = 'case $(wc -l < tries.txt) in 1|2|4) false;; esac';
  f.cli('init', '--project', 'demo', '--review', 'always', '--check', check, '--regression', 'true');
  const { id, state } = f.draft('--start');
  const sessions = (n) => Array(n).fill('worker');
  assert.deepEqual(f.roles(id), [...sessions(3), 'review', ...sessions(2), 'review']);
  assert.equal(state, 'delivered');
});

test('A plan shown while a new base is being merged leaves the work where it can go on', (t) => {
  const f = start(t, 'spread');
  f.remote();
  f.cli('init', '--project', 'demo', '--flow', 'guided', '--merge', 'push', '--accept');
  const push = f.colleague('answer.cjs', 'module.exports = 41');
  const { id } = f.draft('--start');
  execFileSync('/bin/sh', ['-c', push]);
  f.cli('correct', id, 'Say why');
  assert.equal(f.cli('go', id).point.kind, 'plan');
  f.cli('approve', id);
  const { state, point } = f.cli('go', id);
  assert.deepEqual([state, point.kind], ['approval', 'delivery']);
  assert.deepEqual(f.roles(id), ['worker', 'review', 'plan', 'worker', 'review']);
});

test('A note added while the work of a person is checked leaves it as it is', async (t) => {
  const f = start(t);
  const [began, gate] = ['began', 'gate'].map((name) => join(f.tmp, name));
  writeFileSync(gate, '');
  const check = `: > '${began}'; while [ -e '${gate}' ]; do sleep 0.1; done; node --check answer.cjs`;
  f.cli('init', '--project', 'demo', '--regression', check, '--trusted', '--accept');
  const { id } = f.draft();
  const { worktree } = f.cli('go', id, '--manual');
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  const finish = spawn(bin, ['finish', id, 'The answer is 42'], { cwd: f.cwd, env: f.env });
  const done = once(finish, 'exit');
  await until(() => existsSync(began), 'the checks');
  f.cli('note', id, 'Also say why');
  rmSync(gate);
  assert.equal((await done)[0], 0);
  assert.deepEqual([f.get(id).state, f.roles(id)], ['approval', []]);
});

for (const [what, flow, command, ...args] of [
  ['the request changed', 'plain', 'edit', '--criteria', 'Return 42 as a number'],
  ['an edit took its plan back', 'guided', 'edit', '--effort', 'high'],
  ['a note was added', 'plain', 'note', 'Also say why'],
])
  test(`Work handed in before ${what} goes back to a session`, async (t) => {
    const f = start(t);
    const id = await died(f, ['--flow', flow]);
    await until(() => f.run('recover', id).status === 0, 'the ticket to be freed');
    f.cli(command, id, ...args);
    assert.equal(f.cli('go', id).state, 'approval');
    assert.deepEqual(f.roles(id), ['worker', 'worker']);
  });

test('The queue first delivers what a crash has cut, then takes the next ticket', async (t) => {
  const f = start(t, 'apart');
  f.rule();
  const id = await died(f, ['--check', 'node --check answer.cjs'], '--scope', 'note1.txt');
  const { id: next } = f.draft('--scope', 'note2.txt');
  f.cli('launch', next);
  let done;
  await until(() => (done = f.cli('queue', '--budget', '1')).total > 0, 'its turn');
  assert.deepEqual(
    done.tickets.map((x) => [x.id, x.state]),
    [
      [id, 'delivered'],
      [next, 'delivered'],
    ],
  );
  // Nothing was left to do on the first one: only the second one costs.
  assert.deepEqual([f.roles(id), done.spent], [['worker'], 0.02]);
});

test('A step of a bundle that had to wait is started in its turn', async (t) => {
  const f = start(t, 'series');
  f.rule();
  const [first, last] = f.bundle('--auto-start', '--day-budget', '50');
  // Any of its steps asks for the whole.
  f.cli('launch', last.id);
  assert.deepEqual([f.get(first.id).started, f.get(last.id).started], [true, true]);
  assert.equal(f.cli('go', first.id).state, 'delivered');
  const run = f.service();
  await until(() => f.get(last.id).state === 'delivered', 'the second step', 40000);
  assert.match(run.log(), new RegExp('Started ' + last.id));
});

test('A general pause holds the service, and lifting it lets go', async (t) => {
  const f = start(t);
  f.rule();
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  f.cli('admin', 'pause');
  const ticket = f.draft();
  f.cli('launch', ticket.id);
  const run = f.service();
  await until(() => /Launches are paused/.test(run.log()), 'the pause');
  assert.equal(f.get(ticket.id).state, 'open');
  f.cli('admin', 'pause', '--off');
  await until(() => f.get(ticket.id).state === 'delivered', 'the ticket it held');
});

test('An approved delivery is pushed to its base, then deployed once', async (t) => {
  const f = start(t);
  const main = f.remote();
  const proof = join(f.tmp, 'deployed');
  f.rule();
  const init = (...args) => f.run('init', '--project', 'demo', ...args);
  assert.match(init('--deploy', 'true').stderr, /--accept/);
  assert.match(init('--deploy', 'true', '--accept').stderr, /--merge push/);
  assert.match(init('--merge', 'squash').stderr, /--merge push goes with/);
  const command = `echo "$RELAIS_TICKET $RELAIS_COMMIT $(cat answer.cjs) $PWD" >> '${proof}'`;
  assert.equal(init('--merge', 'push', '--deploy', command, '--accept').status, 0);
  const before = main();
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.notEqual(main(), before);
  assert.equal(main(), ticket.evidence.sha);
  const short = ticket.evidence.sha.slice(0, 12);
  assert.deepEqual(
    ticket.milestones.map((m) => [m.stage, m.reference]),
    [
      ['merged', short],
      ['deployed', short],
    ],
  );
  const line = readFileSync(proof, 'utf8').trim().split('\n');
  assert.equal(line.length, 1);
  assert.ok(line[0].startsWith(`${ticket.id} ${ticket.evidence.sha} module.exports = 42`));
  // On a copy of the base, not in the folder of the person.
  assert.ok(!line[0].endsWith(f.cwd));
  assert.equal(f.git('status', '--porcelain'), '');
});

test('A delivery whose host is away for a moment is not stopped by it', async (t) => {
  const f = start(t);
  const main = f.remote();
  f.rule();
  f.env.RELAIS_TEST_FORGE_MS = '1000';
  const check = `${gated(f.tmp)}; node --check answer.cjs`;
  f.cli('init', '--project', 'demo', '--merge', 'push', '--regression', check, '--trusted', '--accept');
  const { id } = f.draft('--start', '--background');
  await until(() => existsSync(join(f.tmp, 'began')), 'the checks');
  // Nothing listens there.
  const far = 'url.http://127.0.0.1:9/';
  f.git('config', far + '.insteadOf', f.tmp + '/');
  writeFileSync(join(f.tmp, 'gate'), '');
  await until(() => f.get(id).state === 'landing', 'the delivery');
  await pause(1500);
  f.git('config', '--remove-section', far);
  await until(
    () => f.get(id).state === 'delivered',
    () => 'its end · ' + f.get(id).point?.text,
  );
  assert.deepEqual([main(), times(f, id, 'incident')], [f.get(id).evidence.sha, 0]);
});

test('A delivery whose host wants a sign-in goes out once there is one, and holds back no other project', async (t) => {
  const f = start(t);
  const main = f.remote();
  const keys = guarded(f);
  const other = another(f, 'zeta');
  f.rule();
  Object.assign(f.env, { RELAIS_TEST_FORGE_MS: '30', RELAIS_TEST_RETRY_MS: '1500' });
  // What goes on by itself is no decision.
  const auto = ['--auto-start', '--day-budget', '50', '--max-decisions', '1', '--trusted', '--accept'];
  const check = `${gated(f.tmp)}; node --check answer.cjs`;
  f.cli('init', '--project', 'demo', '--merge', 'push', '--regression', check, ...auto);
  other('init', '--project', 'zeta', '--check', 'node --check answer.cjs', ...auto);
  other('admin', 'update-project', 'zeta', '--approval', 'checks');
  const { id } = f.draft();
  f.cli('launch', id);
  const run = f.service();
  await until(
    () => existsSync(join(f.tmp, 'began')),
    () => 'the checks · ' + run.log(),
  );
  keys.lose();
  writeFileSync(join(f.tmp, 'gate'), '');
  await until(
    () => times(f, id, 'incident'),
    () => 'what stops it · ' + run.log(),
  );
  const next = other('ticket', 'Answer', '--criteria', 'Return 42').id;
  other('launch', next);
  await until(
    () => f.get(next).state === 'delivered',
    () => 'the other project · ' + run.log(),
  );
  await until(
    () => ended(f, id, UNSIGNED) > 4,
    () => 'more tries than an outage has · ' + run.log(),
    40000,
  );
  keys.find();
  await until(
    () => f.get(id).state === 'delivered',
    () => [f.get(id).state, f.get(id).point?.text, run.log()].join(' · '),
    40000,
  );
  assert.deepEqual([main(), times(f, id, 'incident')], [f.get(id).evidence.sha, 1]);
  assert.deepEqual(f.roles(id), ['worker']);
});

test('Finished work waits for the sign-in its host wants to take it, while other tickets start', async (t) => {
  const f = start(t, 'apart');
  const main = f.remote();
  const keys = guarded(f);
  f.rule();
  Object.assign(f.env, { RELAIS_TEST_FORGE_MS: '30', RELAIS_TEST_RETRY_MS: '1500' });
  const auto = ['--merge', 'push', '--auto-start', '--day-budget', '50'];
  f.cli('init', '--project', 'demo', '--check', 'node --check answer.cjs', ...auto);
  // Anyone may read the repository.
  keys.lose('git-receive-pack');
  // The second one may change the file of the first.
  const note = (n, ...more) => {
    const wants = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`, ...more];
    const { id } = f.cli('ticket', 'Note ' + n, ...wants);
    f.cli('launch', id);
    return id;
  };
  const first = note(1);
  const run = f.service();
  const wait = (check, what) => until(check, () => what + ' · ' + run.log(), 40000);
  await wait(() => times(f, first, 'incident'), 'what stops the first one');
  const next = note(2, '--scope', 'note1.txt');
  await wait(() => times(f, next, 'incident'), 'the work of the next one');
  await wait(() => ended(f, first, UNSIGNED) > 4, 'more tries than an outage has');
  keys.find();
  const ids = [first, next];
  await wait(() => ids.every((id) => f.get(id).state === 'delivered'), 'both deliveries');
  for (const id of ids)
    assert.deepEqual(
      [times(f, id, 'incident'), times(f, id, 'resume'), f.roles(id)],
      [1, 1, ['worker']],
    );
  for (const n of [1, 2]) assert.equal(f.git('show', `${main()}:note${n}.txt`), 'OK');
});

test('A project merges with its own command, squashed or not', async (t) => {
  const f = start(t);
  const main = f.remote();
  const log = join(f.tmp, 'merged');
  f.rule();
  const init = (...args) => f.run('init', '--project', 'demo', ...args);
  assert.match(init('--merge-command', 'true').stderr, /--accept/);
  assert.match(init('--merge-command', 'true', '--accept').stderr, /needs --merge push/);
  // A command that merges nothing is not taken at its word.
  assert.equal(init('--merge', 'push', '--merge-command', 'true', '--accept').status, 0);
  const refused = f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.match(refused.stderr, /Merged commit not found on the base/);
  const [{ id }] = f.cli('status').tickets;
  assert.equal(f.get(id).state, 'paused');
  const squash = [
    'git checkout -q -B landing "origin/$RELAIS_BASE"',
    'git merge -q --squash "$RELAIS_COMMIT"',
    'git -c user.name=CI -c user.email=ci@example.test commit -qm "Squashed $RELAIS_TICKET"',
    'git push -q origin "HEAD:$RELAIS_BASE"',
    'git checkout -q --detach && git branch -qD landing',
    `echo "$RELAIS_BRANCH|$RELAIS_REPO" > '${log}'`,
  ].join(' && ');
  assert.equal(init('--merge-command', squash, '--accept').status, 0);
  f.cli('recheck', id);
  const ticket = f.get(id);
  assert.equal(ticket.state, 'delivered');
  f.git('fetch', '-q', 'origin');
  assert.equal(f.git('log', '-1', '--format=%s', 'origin/main').trim(), 'Squashed ' + id);
  assert.notEqual(main(), ticket.evidence.sha);
  assert.deepEqual(
    ticket.milestones.map((m) => [m.stage, m.reference]),
    [['merged', main().slice(0, 12)]],
  );
  const [branch, repo] = readFileSync(log, 'utf8').trim().split('|');
  assert.ok(branch.includes(id), branch);
  assert.equal(repo, f.cwd);
});

test('A merge command that fails says why, even if its host is gone by then', (t) => {
  const f = start(t);
  f.remote();
  f.rule();
  f.env.RELAIS_TEST_FORGE_MS = '30';
  // Nothing listens there.
  const gone = `git config url.http://127.0.0.1:9/.insteadOf '${f.tmp}/'`;
  const own = ['--merge', 'push', '--merge-command', `${gone}; echo 'No room left'; exit 1`];
  f.cli('init', '--project', 'demo', ...own, '--accept');
  const { stderr } = f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.match(stderr, /Merge command failed · .*No room left/s);
  const [{ id }] = f.cli('status').tickets;
  assert.match(f.get(id).point.text, /No room left/);
});

test('A failed deployment pauses the ticket, and resuming it takes up from there', (t) => {
  const f = start(t);
  const main = f.remote();
  const flag = join(f.tmp, 'ready');
  f.rule();
  const command = `test -f '${flag}' || { echo 'no host to deploy to'; exit 3; }`;
  f.cli('init', '--project', 'demo', '--merge', 'push', '--deploy', command, '--accept');
  const out = f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /Deployment failed · .*no host to deploy to/s);
  const [ticket] = f.cli('status').tickets;
  assert.deepEqual([ticket.state, ticket.point.kind], ['paused', 'machine']);
  assert.equal(ticket.milestones, undefined);
  assert.equal(main(), ticket.evidence.sha);
  writeFileSync(flag, '');
  // What the project checks since then says nothing of what has landed.
  f.cli('init', '--project', 'demo', '--check', 'false');
  // A power cut may leave there what the last deployment wrote.
  writeFileSync(join(f.dir, 'profiles', 'local', 'deploy', 'demo.json'), '');
  const done = f.cli('recheck', ticket.id);
  assert.equal(done.state, 'delivered');
  assert.deepEqual(
    done.milestones.map((m) => m.stage),
    ['merged', 'deployed'],
  );
  assert.equal(f.cli('runs', ticket.id).length, 1);
});

test('A deployment that leaves read-only folders in its copy has succeeded all the same', (t) => {
  const f = start(t);
  f.remote();
  f.rule();
  // Some package managers make them.
  const command = 'mkdir -p cache/module && touch cache/module/a && chmod 500 cache/module';
  f.cli('init', '--project', 'demo', '--merge', 'push', '--deploy', command, '--accept');
  const done = f.cli('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.equal(done.state, 'delivered');
  assert.deepEqual(
    done.milestones.map((m) => m.stage),
    ['merged', 'deployed'],
  );
  assert.deepEqual(readdirSync(join(f.dir, 'profiles', 'local', 'verify')), []);
});

test('A deployment may have a time limit of its own', (t) => {
  const f = start(t);
  f.remote();
  f.rule();
  const init = (...args) => f.run('init', '--project', 'demo', ...args);
  const long = ['--merge', 'push', '--timeout', '5', '--deploy', 'echo Sending; sleep 6', '--accept'];
  assert.match(init(...long, '--deploy-timeout', '43201').stderr, /out of range/);
  assert.equal(init(...long, '--deploy-timeout', '1').status, 0);
  const out = f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.match(out.stderr, /deploy was stopped at its limit of 1 s\. Last line · Sending/);
  assert.match(out.stderr, /init --deploy-timeout 2$/m);
  const [{ id, state }] = f.cli('status').tickets;
  assert.equal(state, 'paused');
  // Longer than a check may last, which keeps its own limit.
  assert.equal(init('--deploy-timeout', '60').status, 0);
  assert.equal(f.cli('recheck', id).state, 'delivered');
  const recipe = () =>
    JSON.parse(readFileSync(join(f.dir, 'profiles', 'local', 'recipes', 'demo.json'), 'utf8'));
  assert.deepEqual([recipe().timeoutSeconds, recipe().deploySeconds], [5, 60]);
  assert.equal(init('--deploy-timeout', 'default').status, 0);
  assert.equal(recipe().deploySeconds, null);
});

test('A deployment that a person stops after a push is taken up again without a session', async (t) => {
  const f = start(t);
  f.remote();
  f.rule();
  f.cli('init', '--project', 'demo', '--merge', 'push', '--deploy', gated(f.tmp), '--accept');
  const { id } = f.draft('--start', '--background');
  await until(() => existsSync(join(f.tmp, 'began')), 'the deployment');
  f.run('stop', id);
  await until(() => !existsSync(marker(f, id)), 'the end of its job');
  const { state, point } = f.get(id);
  assert.deepEqual([state, point.kind, point.step], ['paused', 'pause', 'landing']);
  writeFileSync(join(f.tmp, 'gate'), '');
  assert.equal(f.cli('recheck', id).state, 'delivered');
  assert.deepEqual(f.roles(id), ['worker']);
});

test('A note added once the work is on its base opens no session, and the delivery ends', (t) => {
  const f = start(t);
  const main = f.remote();
  const flag = join(f.tmp, 'ready');
  f.rule();
  const deploy = ['--merge', 'push', '--deploy', `test -f '${flag}'`, '--accept'];
  f.cli('init', '--project', 'demo', ...deploy);
  const out = f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.match(out.stderr, /Deployment failed/);
  const [{ id, evidence }] = f.cli('status').tickets;
  assert.equal(main(), evidence.sha);
  f.cli('note', id, 'Also say why');
  writeFileSync(flag, '');
  assert.equal(f.cli('go', id).state, 'delivered');
  assert.deepEqual(f.roles(id), ['worker']);
});

test('Agents that fill the machine hold up neither a person nor what they approved', async (t) => {
  const f = start(t);
  f.cli('tune', '--max-runs', '1');
  f.cli('admin', 'update-project', 'demo', '--parallel', '2');
  f.cli('init', '--project', 'demo', '--check', 'node --check answer.cjs');
  const [busy, go] = await held(f, 'worker');
  const { id } = f.cli('ticket', 'Write a note', '--criteria', 'It says OK', '--scope', 'note.txt');
  // In the background too, whoever asked reads it: nobody opens the log of a job.
  for (const how of [[], ['--background']])
    assert.match(f.run('go', id, ...how).stderr, /already runs as many jobs/);
  const { worktree } = f.cli('go', id, '--manual');
  writeFileSync(join(worktree, 'note.txt'), 'OK\n');
  f.cli('check', id);
  assert.equal(f.cli('finish', id, 'Write the note').state, 'approval');
  const { evidence } = f.cli('recheck', id);
  f.cli('approve', id, '--commit', evidence.sha);
  const run = f.service();
  await until(
    () => f.get(id).state === 'delivered',
    () => 'the delivery · ' + run.log(),
  );
  assert.equal(f.get(busy).state, 'working');
  go();
  await until(() => f.get(busy).state === 'approval', 'the end of the agent');
});

for (const [by, full] of [
  ['an agent', true],
  ['a person', false],
])
  test(`A review that a delivery opens takes ${full ? 'a' : 'no'} place, for the work of ${by}`, async (t) => {
    const f = start(t, 'spread');
    f.remote();
    f.cli('tune', '--max-runs', '1');
    f.cli('admin', 'update-project', 'demo', '--parallel', '2');
    f.cli('init', '--project', 'demo', '--merge', 'push', '--review', 'always', '--accept');
    const { id } = f.cli('ticket', 'Return 42', '--criteria', 'It returns 42');
    if (full) f.cli('go', id);
    else {
      const { worktree } = f.cli('go', id, '--manual');
      writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
      writeFileSync(join(worktree, 'other.txt'), 'Changed too\n');
      const { evidence } = f.cli('finish', id, 'It returns 42');
      f.cli('review', id, '--manual', '--commit', evidence.sha, '--summary', 'Read');
    }
    const { state, evidence } = f.get(id);
    assert.equal(state, 'approval');
    const { id: next } = f.cli('ticket', 'Write a note', '--criteria', 'It says OK');
    // Someone else brings a part of this change: what is left of it once it is
    // approved is read again.
    execFileSync('/bin/sh', ['-c', f.colleague('other.txt', 'Changed too')]);
    const gate = join(f.tmp, 'agent');
    f.env.FAKE_CLAUDE_GATE = gate;
    writeFileSync(gate + '.review', '');
    f.cli('approve', id, '--commit', evidence.sha);
    const run = f.service();
    await until(
      () => existsSync(gate + '.review.open'),
      () => 'the review · ' + run.log(),
    );
    if (full) assert.match(f.run('go', next).stderr, /already runs as many jobs/);
    else f.cli('go', next, '--background');
    await until(() => full || f.roles(next).length, 'the agent of the next ticket');
    rmSync(gate + '.review');
    await until(() => f.get(id).state === 'approval', 'the end of the review');
    await until(() => ![id, next].some((one) => existsSync(marker(f, one))), 'the end of both jobs');
  });

for (const by of ['a person', 'its checks'])
  test(`A deployment that lasts leaves its place to the next ticket · approved by ${by}`, async (t) => {
    const f = start(t, 'apart');
    f.remote();
    if (by === 'its checks') f.rule();
    const [began, gate] = ['began', 'gate'].map((name) => join(f.tmp, name));
    writeFileSync(gate, '');
    const deploy = `: > '${began}'; while [ -e '${gate}' ]; do sleep 0.1; done`;
    f.cli('tune', '--max-runs', '1');
    f.cli('admin', 'update-project', 'demo', '--parallel', '2');
    const alone = ['--auto-start', '--day-budget', '50', '--accept'];
    const ship = ['--check', 'node --check answer.cjs', '--merge', 'push', '--deploy', deploy];
    f.cli('init', '--project', 'demo', ...ship, ...alone);
    const note = (n, ...args) =>
      f.cli(
        'ticket',
        'Note ' + n,
        '--criteria',
        `Write note${n}.txt`,
        '--scope',
        `note${n}.txt`,
        ...args,
      ).id;
    const id = note(1, '--start', '--background');
    if (by === 'a person') {
      await until(() => f.get(id).state === 'approval', 'the commit to approve');
      f.cli('approve', id, '--commit', f.get(id).evidence.sha);
    }
    const next = note(2);
    f.cli('launch', next);
    const run = f.service();
    await until(
      () => existsSync(began),
      () => 'the deployment · ' + run.log(),
    );
    await until(
      () => ['approval', 'landing'].includes(f.get(next).state),
      () => 'the next ticket · ' + run.log(),
    );
    assert.equal(f.get(id).state, 'landing');
    rmSync(gate);
    await until(() => f.get(id).state === 'delivered', 'the end of the deployment');
    await until(() => ![id, next].some((one) => existsSync(marker(f, one))), 'the end of both jobs');
  });

// A project with one place, whose work is pushed then deployed: each deployment
// leaves a line, then waits for the test.
const shipping = (t, ...more) => {
  const f = start(t, 'apart');
  f.main = f.remote();
  f.rule();
  const deploy = `echo try >> '${f.tmp}/tries'; ${gated(f.tmp)}`;
  const ship = ['--check', 'node --check answer.cjs', '--merge', 'push', '--deploy', deploy];
  f.cli('init', '--project', 'demo', ...ship, '--auto-start', '--day-budget', '50', '--accept', ...more);
  f.tries = () => readFileSync(join(f.tmp, 'tries'), 'utf8').split('\n').length - 1;
  f.opens = () => writeFileSync(join(f.tmp, 'gate'), '');
  f.note = (n, scope = `note${n}.txt`) => {
    const { id } = f.cli('ticket', 'Note ' + n, '--criteria', `Write note${n}.txt`, '--scope', scope);
    return f.cli('launch', id).id;
  };
  f.landed = (n) => f.git('ls-tree', '--name-only', f.main()).includes(`note${n}.txt`);
  return f;
};
const DEPLOYED = 'Merged. Deployment under way.';
// Killed, a process takes a moment to go, and another one to be forgotten.
const over = (pid) => {
  try {
    return /\) [ZX] /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return true;
  }
};

test('A deployment leaves the place and the files of its ticket to the next one of the project', async (t) => {
  const f = shipping(t, '--deploy-timeout', '14400');
  const first = f.note(1);
  const next = f.note(2, 'note1.txt,note2.txt');
  const run = f.service();
  await until(
    () => existsSync(join(f.tmp, 'began')),
    () => 'the deployment · ' + run.log(),
  );
  const { state, point } = f.get(first);
  assert.deepEqual([state, point.kind, point.text], ['landing', 'forge', DEPLOYED]);
  // After the one that may run before it, its own.
  assert.ok(point.until > Date.now() + 8 * 3600_000, String(point.until - Date.now()));
  const shown = f.run('show', first).stdout;
  assert.match(shown, /Merged\. Deployment under way\./);
  assert.doesNotMatch(shown, /Deliver with claude-relais land/);
  assert.match(f.run('show', first, '--lang', 'fr').stdout, /Place libérée · Fusionné\. Déploiement/);
  const plan = () => f.run('status', '--plan').stdout;
  assert.match(plan(), new RegExp(first + ' · Waits · Merged\\. Deployment under way\\.'));
  await until(
    () => f.landed(2),
    () => 'the next ticket · ' + run.log() + plan(),
  );
  await until(() => f.get(next).point?.text === DEPLOYED, 'its place left in turn');
  assert.deepEqual([f.get(first).state, f.tries(), f.cli('inbox').total], ['landing', 1, 0]);
  f.opens();
  for (const id of [first, next]) await until(() => f.get(id).state === 'delivered', 'the end of ' + id);
  assert.deepEqual(
    f.get(first).milestones.map((m) => m.stage),
    ['merged', 'deployed'],
  );
});

test('A deployment cut with its machine starts again, though another ticket has its place', async (t) => {
  const f = shipping(t);
  const gate = join(f.tmp, 'agent');
  f.env.FAKE_CLAUDE_GATE = gate;
  const first = f.note(1);
  let run = f.service();
  await until(
    () => existsSync(join(f.tmp, 'began')),
    () => 'the deployment · ' + run.log(),
  );
  writeFileSync(gate + '.worker', '');
  const next = f.note(2);
  await until(
    () => existsSync(gate + '.worker.open'),
    () => 'the agent of the next ticket · ' + run.log(),
  );
  const { rev } = f.get(first);
  const plan = () => f.run('status', '--plan').stdout;
  const cut = async () => {
    const { pid } = JSON.parse(readFileSync(marker(f, first), 'utf8'));
    run.child.kill('SIGKILL');
    process.kill(pid, 'SIGKILL');
    // The machine comes back with none of its processes.
    await until(() => over(pid), 'the end of the job');
    run = f.service();
  };
  await cut();
  await until(
    () => f.tries() === 2,
    () => 'the deployment taken up again · ' + run.log() + plan(),
  );
  // Nothing of it was told: nobody had anything to do.
  const { state, point, rev: same } = f.get(first);
  assert.deepEqual([state, point.text, same], ['landing', DEPLOYED, rev]);
  // It is not tried for ever: cut once more, it asks for a place in its turn.
  await cut();
  await until(
    () => f.get(first).state === 'paused',
    () => 'what was cut twice · ' + run.log(),
  );
  assert.deepEqual([f.tries(), f.get(next).state], [2, 'working']);
  f.opens();
  rmSync(gate + '.worker');
  for (const id of [first, next])
    await until(
      () => f.get(id).state === 'delivered',
      () => 'the end of ' + id + ' · ' + run.log(),
    );
});

// The machine goes down while it deploys a ticket.
const unplugged = async (t) => {
  const f = shipping(t);
  const id = f.note(1);
  const run = f.service();
  await until(
    () => existsSync(join(f.tmp, 'began')),
    () => 'the deployment · ' + run.log(),
  );
  const { pid } = JSON.parse(readFileSync(marker(f, id), 'utf8'));
  run.child.kill('SIGKILL');
  process.kill(pid, 'SIGKILL');
  await until(() => over(pid), 'the end of the job');
  // Deployed again, it is delivered.
  f.again = async (run) => {
    await until(
      () => f.tries() === 2,
      () => 'the deployment taken up again · ' + run.log(),
    );
    f.opens();
    await until(
      () => f.get(id).state === 'delivered',
      () => 'the end of it · ' + run.log(),
    );
  };
  return { f, id };
};

test('What another process was about to deliver is taken up once that one is gone', async (t) => {
  const { f, id } = await unplugged(t);
  f.env.RELAIS_TEST_RETRY_MS = '500';
  const other = spawn('sleep', ['60']);
  t.after(() => other.kill());
  const db = new DatabaseSync(join(f.dir, 'runtime.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  db.prepare('INSERT INTO delivering VALUES(?,?,NULL)').run(marker(f, id), other.pid);
  db.close();
  const run = f.service();
  await until(() => run.log().includes('Service ready'), 'the service');
  await pause(1500);
  assert.equal(f.tries(), 1);
  // It says nothing as it ends, and no event comes.
  other.kill('SIGKILL');
  await f.again(run);
});

test('A delivery that this machine could not launch says why, and is tried again', async (t) => {
  const { f, id } = await unplugged(t);
  const log = join(marker(f, id), '..', 'launcher.log');
  rmSync(log);
  mkdirSync(log);
  const run = f.service();
  const why = () => run.log().includes(`${id} · Is a directory`);
  await until(why, () => 'what stopped it · ' + run.log());
  assert.equal(f.tries(), 1);
  rmSync(log, { recursive: true });
  await f.again(run);
});

test('A deployment that brought several deliveries is not run again for each of them', async (t) => {
  const f = shipping(t);
  const push = f.colleague('other.txt', 'Theirs', 'git pull -q origin main');
  const deploy = [
    `echo try >> '${f.tmp}/tries'`,
    gated(f.tmp),
    // The base moves once more while the second one runs.
    `[ "$(wc -l < '${f.tmp}/tries')" != 2 ] || ${push}`,
  ];
  f.cli('init', '--project', 'demo', '--deploy', deploy.join('; '), '--accept');
  const ids = [1, 2, 3].map((n) => f.note(n));
  const run = f.service();
  for (const n of [1, 2, 3])
    await until(
      () => f.landed(n),
      () => `delivery ${n} · ` + run.log(),
    );
  for (const id of ids) await until(() => f.get(id).point?.text === DEPLOYED, 'the place of ' + id);
  f.opens();
  for (const id of ids)
    await until(
      () => f.get(id).state === 'delivered',
      () => 'the end of ' + id + ' · ' + run.log(),
    );
  assert.equal(f.tries(), 2);
  const last = ids.map((id) => f.get(id).milestones.find((m) => m.stage === 'deployed').reference);
  assert.equal(last[1], last[2]);
});

// A project whose tickets change the same files. Its full check leaves a line
// each time, and so does its deployment.
const chaining = (t, full, ...more) => {
  const f = start(t, 'apart');
  f.main = f.remote();
  f.rule();
  f.env.FAKE_CLAUDE_GATE = join(f.tmp, 'agent');
  const line = (name) => `echo x >> '${join(f.tmp, name)}'`;
  const lines = (name) => () =>
    existsSync(join(f.tmp, name)) ? readFileSync(join(f.tmp, name), 'utf8').split('\n').length - 1 : 0;
  Object.assign(f, { fulls: lines('full'), tries: lines('tries') });
  const checks = ['--check', 'node --check answer.cjs', '--regression', `${line('full')}; ${full}`];
  const ship = ['--merge', 'push', '--deploy', line('tries')];
  const alone = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
  f.cli('init', '--project', 'demo', ...checks, ...ship, ...alone, ...more);
  f.note = (n, title = 'Note ' + n) => {
    const scope = `note${n}.txt,shared.txt`;
    const { id } = f.cli('ticket', title, '--criteria', `Write note${n}.txt`, '--scope', scope);
    return f.cli('launch', id).id;
  };
  f.landed = (n) => f.git('ls-tree', '--name-only', f.main()).includes(`note${n}.txt`);
  const service = f.service;
  f.service = () => {
    const run = service();
    const said = ({ id }) => [id, ...f.said(id).reverse()].join('\n  ');
    const how = (what) => () =>
      [
        what,
        run.log(),
        f.run('status', '--plan').stdout,
        ...f.cli('status', '--all').tickets.map(said),
      ].join('\n');
    run.ends = async (...ids) => {
      for (const id of ids)
        await until(() => f.get(id).state === 'delivered', how('the end of ' + id), 60000);
    };
    run.how = how;
    // The session of a note that is held has written its file.
    run.opens = (n) => {
      const open = `${f.env.FAKE_CLAUDE_GATE}.worker.note${n}.open`;
      return until(() => existsSync(open), how('the session of note ' + n), 40000);
    };
    // The next one works on what this one has left.
    run.rests = (id) => until(() => f.get(id).point?.holds, how('the rest of ' + id), 40000);
    return run;
  };
  // Holds the session of a note at its end, until this is called.
  f.holds = (n) => {
    const gate = `${f.env.FAKE_CLAUDE_GATE}.worker.note${n}`;
    writeFileSync(gate, '');
    return () => rmSync(gate);
  };
  return f;
};
const PASSES = 'node --check answer.cjs';
const CHAINED = 'rest · Ready. It lands together with another ticket that changes the same files.';

test('Tickets that change the same files land together, after one full check and one deployment', async (t) => {
  const f = chaining(t, PASSES, '--chain', '3');
  const goes = f.holds(3);
  const ids = [1, 2, 3].map((n) => f.note(n));
  const run = f.service();
  await run.rests(ids[1]);
  assert.deepEqual([f.get(ids[0]).state, f.fulls(), f.landed(1)], ['landing', 0, false]);
  assert.ok(f.said(ids[0]).includes(CHAINED));
  const shown = f.run('show', ids[0], '--lang', 'fr').stdout;
  assert.match(shown, /Prêt\. Il sera livré avec un autre ticket qui touche les mêmes fichiers\./);
  assert.doesNotMatch(shown, /claude-relais land/);
  // Nobody has anything to do with them.
  assert.equal(f.cli('inbox').total, 0);
  goes();
  await run.ends(...ids);
  assert.deepEqual([f.fulls(), f.tries()], [1, 1]);
  const all = ids.map(f.get);
  assert.deepEqual(
    all.map((one) => one.on),
    [undefined, [ids[0]], [ids[1], ids[0]]],
  );
  // Each of them has its own checks and its own session, and none has a second.
  assert.deepEqual(
    all.map((one) => one.evidence.gates),
    [['check'], ['check'], ['check', 'regression']],
  );
  for (const id of ids) assert.deepEqual(f.roles(id), ['worker']);
  for (const n of [1, 2, 3]) {
    assert.ok(f.landed(n));
    assert.deepEqual(all[n - 1].evidence.files, [`note${n}.txt`]);
  }
  const ways = all.map((one) => [one.delivery, one.milestones.map((m) => [m.stage, m.reference])]);
  assert.deepEqual(ways, [ways[2], ways[2], ways[2]]);
  assert.deepEqual(
    ways[0][1].map(([stage]) => stage),
    ['merged', 'deployed'],
  );
});

test('A project may have each ticket land by itself, and others land two by two', async (t) => {
  for (const [chain, fulls] of [
    ['1', 3],
    ['default', 2],
  ]) {
    const f = chaining(t, PASSES, '--chain', chain);
    const ids = [1, 2, 3].map((n) => f.note(n));
    await f.service().ends(...ids);
    assert.deepEqual([f.fulls(), f.tries()], [fulls, fulls], chain);
    const rests = ids.filter((id) => f.said(id).includes(CHAINED));
    assert.deepEqual(rests, chain === '1' ? [] : [ids[0]]);
  }
});

test('Where the checks approve nothing by rule, each ticket lands by itself', async (t) => {
  const f = chaining(t, PASSES, '--auto-land', '--sensitive', 'answer.cjs');
  f.cli('admin', 'update-project', 'demo', '--approval', 'person');
  const ids = [1, 2].map((n) => f.note(n));
  await f.service().ends(...ids);
  assert.deepEqual([f.fulls(), f.tries()], [2, 2]);
  for (const id of ids) assert.ok(!f.said(id).includes(CHAINED));
});

test('A full check that fails stops the last ticket, and the one under it lands alone', async (t) => {
  const f = chaining(t, 'test ! -f note2.txt');
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await run.ends(first);
  const { state, point } = f.get(last);
  assert.deepEqual([state, point.kind], ['paused', 'return']);
  assert.deepEqual([f.landed(1), f.landed(2)], [true, false]);
  // Its session was told whose work it has before it.
  const told = readFileSync(join(marker(f, last), '..', 'next.txt'), 'utf8');
  assert.ok(told.includes(`This work lands together with ${first}, which it is built on`), told);
  // What was right in the first one is not checked twice.
  assert.deepEqual(f.get(first).evidence.gates, ['check', 'regression']);
  assert.deepEqual(f.roles(first), ['worker']);
  // Once the project lets it pass, the last one goes on from what has landed.
  f.cli('init', '--project', 'demo', '--regression', PASSES, '--trusted', '--accept');
  f.cli('go', last, '--retry');
  assert.equal(f.get(last).state, 'delivered');
  assert.ok(f.landed(2));
});

test('What was withdrawn does not land with the ticket built on it', async (t) => {
  const f = chaining(t, PASSES);
  const goes = f.holds(2);
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await run.opens(2);
  f.cli('stop', first);
  f.cli('retire', first);
  goes();
  await run.ends(last);
  assert.deepEqual([f.landed(1), f.landed(2), f.fulls()], [false, true, 1]);
  assert.deepEqual(f.get(last).evidence.files, ['note2.txt']);
});

test('The session that has to do without what was withdrawn is told so', async (t) => {
  const f = chaining(t, 'test -f note1.txt');
  const goes = f.holds(2);
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await run.opens(2);
  f.cli('stop', first);
  f.cli('retire', first);
  goes();
  await until(() => f.get(last).state === 'paused', run.how('the failure'), 60000);
  const told = readFileSync(join(marker(f, last), '..', 'next.txt'), 'utf8');
  assert.ok(told.startsWith(`This work was built on ${first}, which was withdrawn or has landed`), told);
  assert.deepEqual([f.landed(1), f.landed(2)], [false, false]);
});

test('Work built on a ticket that someone has stopped waits for what becomes of it', async (t) => {
  const f = chaining(t, PASSES);
  const goes = f.holds(2);
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await run.opens(2);
  f.cli('stop', first);
  goes();
  await run.rests(last);
  const waits = `after ${first}, which it is built on`;
  await until(() => f.run('status', '--plan').stdout.includes(waits), run.how('its word'));
  const refused = f.run('land', last);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /Finish or withdraw first the ticket that this work is built on: R-/);
  assert.ok(refused.stderr.includes(first));
  assert.deepEqual(
    [f.get(last).state, f.landed(1), f.landed(2), f.fulls()],
    ['landing', false, false, 0],
  );
  f.cli('retire', first);
  await run.ends(last);
  assert.deepEqual([f.landed(1), f.landed(2), f.fulls()], [false, true, 1]);
  // What the first one brought went out of it without another session.
  assert.deepEqual(f.roles(last), ['worker']);
});

test('A request is not merged while a ticket that it holds is stopped', async (t) => {
  for (const [then, pace] of [
    ['go', '30'],
    ['retire', '500'],
  ]) {
    const f = chaining(t, PASSES);
    const vars = { RELAIS_FORGE_PENDING: '1000000', RELAIS_TEST_FORGE_MS: pace };
    const request = forge(f, 'github', vars);
    f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash', '--deploy', '');
    const [first, last] = [1, 2].map((n) => f.note(n));
    const run = f.service();
    await until(() => f.get(first).point?.with === last, run.how('the request'), 60000);
    f.cli('stop', first);
    request.host('green');
    const word = `after ${first}, which it is built on`;
    await until(() => f.run('status', '--plan').stdout.includes(word), run.how('its word'));
    // Nobody has to wait for it meanwhile, nor does what it might still cost.
    const seen = request.count('seen');
    let [all, idle] = [0, 0];
    await until(
      () => {
        all++;
        idle += waits(f, last);
        return request.count('seen') > seen + 3;
      },
      run.how('the watch'),
      40000,
    );
    assert.ok(idle > all / 2, `${idle} of ${all}`);
    assert.deepEqual([f.get(last).state, f.landed(1), f.landed(2)], ['approval', false, false], then);
    f.cli(then, first);
    await run.ends(...(then === 'go' ? [first, last] : [last]));
    assert.deepEqual([f.landed(1), f.landed(2)], [then === 'go', true], then);
    // Nothing of its own work has changed: no other session is paid for it.
    assert.deepEqual(f.roles(last), ['worker'], then);
  }
});

test('Work with nothing to change needs no session, even if its preparation fails', async (t) => {
  const f = chaining(t, PASSES);
  const request = forge(f, 'github', { RELAIS_FORGE_PENDING: '1000000' });
  const broken = join(f.tmp, 'broken');
  const ship = ['--delivery', 'github', '--merge', 'squash', '--deploy', ''];
  const once = `test ! -e '${broken}' || { rm '${broken}'; false; }`;
  f.cli('init', '--project', 'demo', ...ship, '--prepare', once, '--accept');
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await until(() => f.get(first).point?.with === last, run.how('the request'), 60000);
  f.cli('stop', first);
  writeFileSync(broken, '');
  request.host('green');
  f.cli('retire', first);
  await until(() => f.get(last).state === 'delivered', run.how('the end'), 40000);
  assert.deepEqual([existsSync(broken), f.landed(1), f.landed(2)], [false, false, true]);
  assert.deepEqual(f.roles(last), ['worker']);
});

test('A ticket withdrawn from a request of three leaves it, however late', async (t) => {
  const f = chaining(t, PASSES, '--chain', '3');
  const request = forge(f, 'github', { RELAIS_FORGE_PENDING: '1000000' });
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash', '--deploy', '');
  const [first, middle, last] = [1, 2, 3].map((n) => f.note(n));
  let run = f.service();
  await until(() => f.get(first).point?.with === last, run.how('the request'), 60000);
  f.cli('stop', first);
  request.host('green');
  const { pid } = JSON.parse(readFileSync(marker(f, last), 'utf8'));
  run.child.kill('SIGKILL');
  process.kill(pid, 'SIGKILL');
  await until(() => over(pid), 'the end of the watch');
  // No time passes for the request while it waits for a person.
  f.env.RELAIS_TEST_WATCH_MS = '500';
  const seen = request.count('seen');
  run = f.service();
  await until(() => request.count('seen') > seen + 12, run.how('the watch'), 40000);
  assert.deepEqual([f.get(last).state, f.landed(3)], ['approval', false]);
  delete f.env.RELAIS_TEST_WATCH_MS;
  f.cli('retire', first);
  await run.ends(middle, last);
  assert.deepEqual([1, 2, 3].map(f.landed), [false, true, true]);
  // Neither needs another session. The last one, which does not name the first,
  // would tell its next one all the same.
  assert.deepEqual([middle, last].map(f.roles), [['worker'], ['worker']]);
  assert.deepEqual(f.get(last).on, [middle]);
  const { withdrawn } = JSON.parse(readFileSync(join(marker(f, last), '..', 'work.json'), 'utf8'));
  assert.deepEqual(withdrawn.ids, [first]);
});

test('A note added to a ticket at rest is read before its work lands', async (t) => {
  const f = chaining(t, PASSES);
  const goes = f.holds(2);
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await run.opens(2);
  f.cli('note', first, 'Mind the accents.');
  await until(() => f.get(first).state !== 'landing', run.how('the note'));
  assert.ok(f.said(first).some((s) => /the session reads it before the delivery/.test(s)));
  goes();
  await run.ends(first, last);
  assert.deepEqual(f.roles(first), ['worker', 'worker']);
  assert.deepEqual([f.fulls(), f.tries()], [1, 1]);
});

test('A ticket corrected under two others is checked whole once, with both of them', async (t) => {
  const f = chaining(t, PASSES, '--chain', '3');
  const goes = f.holds(3);
  const ids = [1, 2, 3].map((n) => f.note(n));
  const run = f.service();
  await run.opens(3);
  f.cli('note', ids[0], 'Write note1.txt again, better.');
  // Its session waits for the place of the third one, which ends on what it has.
  await until(() => f.get(ids[0]).state === 'paused', run.how('the note'), 40000);
  goes();
  await run.ends(...ids);
  assert.deepEqual([f.fulls(), f.tries()], [1, 1]);
  assert.deepEqual(ids.map(f.roles), [['worker', 'worker'], ['worker'], ['worker']]);
  assert.equal(f.git('show', f.main() + ':note1.txt').trim(), 'Better');
  assert.ok(f.landed(2) && f.landed(3));
});

test('A person delivers a ticket at rest at once, and the one built on it goes on', async (t) => {
  const f = chaining(t, PASSES);
  const goes = f.holds(2);
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await run.rests(first);
  f.cli('land', first);
  assert.deepEqual([f.get(first).state, f.landed(1), f.fulls()], ['delivered', true, 1]);
  goes();
  await run.ends(last);
  assert.ok(f.landed(2));
  assert.deepEqual(f.get(last).evidence.files, ['note2.txt']);
  assert.deepEqual(f.get(last).evidence.gates, ['check', 'regression']);
});

test('A ticket corrected, then landed by itself, keeps its last form under the one built on it', async (t) => {
  const f = chaining(t, PASSES);
  const goes = f.holds(2);
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await run.opens(2);
  f.cli('stop', last);
  f.cli('note', first, 'Write note1.txt again, better.');
  await run.ends(first);
  goes();
  f.cli('go', last);
  await run.ends(last);
  assert.equal(f.git('show', f.main() + ':note1.txt').trim(), 'Better');
  assert.ok(f.landed(2));
  assert.deepEqual(f.get(last).evidence.files, ['note2.txt']);
  assert.deepEqual([f.fulls(), f.tries()], [2, 2]);
});

test('A chain that the machine cuts lands once, and nothing of it stays behind', async (t) => {
  const f = chaining(t, PASSES);
  f.cli(
    'init',
    '--project',
    'demo',
    '--deploy',
    `echo x >> '${f.tmp}/tries'; ${gated(f.tmp)}`,
    '--accept',
  );
  const ids = [1, 2].map((n) => f.note(n));
  let run = f.service();
  await run.rests(ids[0]);
  const db = new DatabaseSync(join(f.dir, 'profiles', 'local', 'store.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  const { data } = db.prepare('SELECT data FROM tickets WHERE id=?').get(ids[0]);
  await until(
    () => existsSync(join(f.tmp, 'began')),
    () => 'the deployment · ' + run.log(),
    40000,
  );
  // Its files are free, like those of the ticket that has taken it along.
  await until(() => f.get(ids[0]).point?.with === ids[1], 'the files of the first one');
  assert.match(f.run('show', ids[0]).stdout, /On its way with another ticket, which holds its work\./);
  const { pid } = JSON.parse(readFileSync(marker(f, ids[1]), 'utf8'));
  run.child.kill('SIGKILL');
  process.kill(pid, 'SIGKILL');
  await until(() => over(pid), 'the end of the job');
  writeFileSync(join(f.tmp, 'gate'), '');
  run = f.service();
  await run.ends(...ids);
  assert.deepEqual([f.fulls(), f.tries()], [1, 2]);
  // Left there by a job that could not close it, it is closed all the same.
  db.prepare('UPDATE tickets SET rev=rev+1,data=? WHERE id=?').run(data, ids[0]);
  db.close();
  assert.equal(f.get(ids[0]).state, 'landing');
  run.child.kill();
  run = f.service();
  await run.ends(ids[0]);
  assert.deepEqual([f.fulls(), f.tries()], [1, 2]);
  const [first, last] = ids.map((id) => f.get(id).milestones.map((m) => [m.stage, m.reference]));
  assert.deepEqual(first, last);
});

test('Tickets that land together go out as one request, with a commit for each', async (t) => {
  const f = chaining(t, PASSES);
  const request = forge(f, 'github', { RELAIS_FORGE_PENDING: '2' });
  const merge = `echo "$RELAIS_TICKET with $RELAIS_WITH" > '${f.tmp}/merged'; ${SQUASH}`;
  const ship = ['--delivery', 'github', '--merge', 'squash', '--merge-command', merge];
  f.cli('init', '--project', 'demo', ...ship, '--deploy', gated(f.tmp), '--accept');
  // What the agents say to other projects is not for whoever reads the request.
  f.cli('admin', 'project', 'website');
  const summary = 'The note is there.\n\n→ website: Read it on the price page';
  f.env.FAKE_CLAUDE_NAMES = JSON.stringify({ summary });
  const ids = [f.note(1, 'feat: first note'), f.note(2, 'fix: second note')];
  const main = f.main();
  const run = f.service();
  await until(() => existsSync(join(f.tmp, 'began')), run.how('the deployment'), 60000);
  // The files of both are free.
  await until(() => f.get(ids[0]).point?.with === ids[1], run.how('the files of the first one'));
  assert.deepEqual([f.get(ids[1]).state, f.get(ids[1]).point.text], ['approval', DEPLOYED]);
  writeFileSync(join(f.tmp, 'gate'), '');
  await run.ends(...ids);
  const { title, body, shown } = request();
  assert.equal(title, 'feat: first note');
  for (const text of [...ids, 'feat: first note']) assert.ok(body.includes(text), body);
  assert.equal(body.split('The note is there.').length, 3, body);
  assert.ok(!body.includes('price page'), body);
  const names = f.git('log', '--format=%s', `${main}..${shown}`).split('\n');
  assert.deepEqual(names, ['fix: second note', 'feat: first note']);
  assert.equal(f.git('diff', '--name-only', main, shown + '^'), 'note1.txt');
  assert.equal(readFileSync(join(f.tmp, 'merged'), 'utf8').trim(), `${ids[1]} with ${ids[0]}`);
  const [first, last] = ids.map(f.get);
  assert.deepEqual([first.delivery, last.delivery, f.fulls()], [last.link, last.link, 1]);
  // A ticket that depends on the first one finds its work on the base.
  assert.deepEqual(
    first.milestones.map((m) => [m.stage, m.reference]),
    ['merged', 'deployed'].map((stage) => [stage, f.main().slice(0, 12)]),
  );
  assert.ok(f.landed(1) && f.landed(2));
});

test('A request whose checks fail stops the last ticket, and the one under it has its own', async (t) => {
  const f = chaining(t, PASSES);
  const request = forge(f, 'github', { RELAIS_FORGE_RED: 'Note 2' });
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash', '--deploy', '');
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await run.ends(first);
  const { state, link } = f.get(last);
  assert.deepEqual([state, link], ['paused', undefined]);
  assert.deepEqual([f.landed(1), f.landed(2), f.fulls()], [true, false, 2]);
  assert.equal(request().title, 'Note 1');
  assert.deepEqual(f.roles(first), ['worker']);
});

test('A note to a ticket on its way with another one is read if that one fails', async (t) => {
  const f = chaining(t, PASSES);
  const red = { RELAIS_FORGE_PENDING: '1000000', RELAIS_FORGE_RED: 'Note 2' };
  const request = forge(f, 'github', red);
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash', '--deploy', '');
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await until(() => f.get(first).point?.with === last, run.how('the request'), 60000);
  f.cli('note', first, 'Write note1.txt again, better.');
  request.host('green');
  await run.ends(first);
  assert.deepEqual([f.get(last).state, f.roles(first)], ['paused', ['worker', 'worker']]);
  assert.equal(f.git('show', f.main() + ':note1.txt').trim(), 'Better');
});

test('A deployment that fails once for two tickets is run again once for both', async (t) => {
  const f = chaining(t, PASSES);
  const deploy = `echo x >> '${f.tmp}/tries'; test -e '${f.tmp}/repaired'`;
  f.cli('init', '--project', 'demo', '--deploy', deploy, '--accept');
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await until(() => f.get(last).state === 'paused', run.how('the failure'), 60000);
  assert.ok(f.landed(1) && f.landed(2));
  // Another ticket may come and go: what has landed waits for the person.
  const other = f.cli('ticket', 'Other', '--criteria', 'Write note3.txt', '--scope', 'note3.txt').id;
  f.cli(
    'init',
    '--project',
    'demo',
    '--deploy',
    `test -e '${f.tmp}/other' || { ${deploy}; }`,
    '--accept',
  );
  writeFileSync(join(f.tmp, 'other'), '');
  f.cli('launch', other);
  await run.ends(other);
  assert.deepEqual([f.get(first).state, f.get(first).point.with, f.tries()], ['landing', last, 1]);
  rmSync(join(f.tmp, 'other'));
  writeFileSync(join(f.tmp, 'repaired'), '');
  f.cli('recheck', last);
  await run.ends(last, first);
});

test('The worktree of a delivered ticket goes after a while, and its branch stays', async (t) => {
  const f = start(t, 'apart');
  f.rule();
  f.cli('init', '--project', 'demo', '--check', 'node --check answer.cjs');
  const work = (id) => JSON.parse(readFileSync(join(marker(f, id), '..', 'work.json'), 'utf8'));
  const [old, edited, recent, last] = [1, 2, 3, 4].map((n) => {
    const wants = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`];
    const { id, state } = f.cli('ticket', 'Note ' + n, ...wants, '--start');
    assert.equal(state, 'delivered');
    return id;
  });
  // The day after.
  const before = Date.now() - 25 * 3600_000;
  const db = new DatabaseSync(join(f.dir, 'profiles', 'local', 'store.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  for (const id of [old, edited, last]) {
    db.prepare('UPDATE tickets SET rev=rev+1,updated=? WHERE id=?').run(before, id);
    utimesSync(join(marker(f, id), '..', 'work.json'), before / 1000, before / 1000);
  }
  db.close();
  writeFileSync(join(work(edited).path, 'mine.txt'), 'Not saved\n');
  // What Git ignores goes with the worktree.
  writeFileSync(join(f.cwd, '.git', 'info', 'exclude'), 'dist\n');
  mkdirSync(join(work(old).path, 'dist'));
  writeFileSync(join(work(old).path, 'dist', 'app.js'), 'built\n');
  const change = f.run('diff', old).stdout;
  assert.match(change, /note1\.txt/);
  const trees = () => [old, edited, recent, last].map((id) => existsSync(work(id).path));
  // Jobs that were cut short have left their copies of a commit, and others work.
  const copies = join(f.dir, 'profiles', 'local', 'verify');
  for (const name of ['verify-cut', 'verify-works'])
    f.git('worktree', 'add', '-q', '--detach', join(copies, name));
  const joint = [process.pid, 2 ** 30].map((pid) => `joint-${pid}-peers`);
  for (const name of joint) mkdirSync(join(copies, name));
  for (const name of ['verify-cut', ...joint])
    utimesSync(join(copies, name), before / 1000, before / 1000);
  const run = f.service();
  await until(
    () => !trees()[0],
    () => 'the first worktree · ' + run.log(),
  );
  const kept = 'its work is in relais/demo/integration';
  const word = `Ticket delivered, its worktree is deleted · ${old} · demo · ${kept}`;
  await until(() => run.log().includes(word), 'its word');
  assert.deepEqual(trees(), [false, true, true, true]);
  assert.deepEqual(readdirSync(copies).sort(), [joint[0], 'verify-works']);
  assert.doesNotMatch(f.git('worktree', 'list'), /verify-cut/);
  assert.match(f.git('branch', '--list', 'relais/demo/' + old), new RegExp(old));
  assert.equal(f.run('diff', old).stdout, change);
  // Asked for by hand, no time has to pass.
  const look = f.run('tidy', '--dry-run').stdout;
  const goes = 'Tickets delivered whose worktree goes, their branches stay';
  assert.match(
    look,
    new RegExp(`^${goes} · 1 · \\d+\\.\\d GB\n {2}${recent} · demo · Note 3 · ${kept}\n`),
  );
  assert.match(look, new RegExp(`${edited} · demo · Note 2 · it holds changes that no commit has`));
  assert.match(look, new RegExp(`${last} · demo · Note 4 · it shows the last delivery`));
  assert.deepEqual(trees(), [false, true, true, true]);
  const told = /^3 · .* · 1 removed after their delivery · 2 stay after their delivery: /;
  assert.match(f.cli('doctor').worktrees, told);
  f.git('merge', '-q', '--ff-only', 'relais/demo/integration');
  // A pass that was cut short has left one without a name to go by, and another
  // one that it had just taken out of its place.
  const project = join(work(old).path, '..');
  const aside = (id) => join(project, `.gone-${id}-1`);
  mkdirSync(join(aside(old), 'dist'), { recursive: true });
  writeFileSync(join(aside(old), 'dist', 'app.js'), 'built\n');
  renameSync(work(recent).path, aside(recent));
  // What could not be deleted says why there, where doctor sends them.
  const report = join(f.dir, 'profiles', 'local', 'tidied.json');
  const { at, left } = JSON.parse(readFileSync(report, 'utf8'));
  const resists = 'these files of it cannot be deleted: dist';
  writeFileSync(report, JSON.stringify({ at, left: { ...left, [old]: resists } }));
  const next = f.run('tidy', '--dry-run').stdout;
  assert.match(next, new RegExp(`^${goes} · 2 · `));
  assert.match(next, new RegExp(`${old} · demo · ${resists}`));
  const done = f.cli('tidy');
  assert.equal(done.stopped, undefined);
  assert.deepEqual(
    [done.removed.map((row) => `${row.id} ${row.landed}`).sort(), done.left.length],
    [[`${recent} main`, `${last} main`].sort(), 1],
  );
  assert.deepEqual(readdirSync(project), [edited]);
  assert.deepEqual(trees(), [false, true, false, false]);
  assert.match(f.run('tidy', '--lang', 'fr').stdout, /Laissés tels quels · 1\n.*aucun commit n’a/);
  assert.match(f.cli('doctor').worktrees, /^1 · .* · 3 removed after their delivery · 1 stay/);
  // Asked about, one is there again, whatever a command that was killed has left.
  writeFileSync(marker(f, old), JSON.stringify({ pid: 2 ** 30, stamp: 'gone' }));
  assert.match(f.run('consult', old, 'Why this note?').stdout, /I checked the calculation/);
  assert.deepEqual(trees(), [true, true, false, false]);
  // Nobody has looked at the files of one that was only taken out of its place when
  // something else had Git forget it.
  renameSync(work(edited).path, aside(edited));
  f.git('worktree', 'prune');
  const unknown = f.cli('tidy');
  const first = { id: old, project: 'demo', title: 'Note 1', landed: 'main' };
  assert.deepEqual(unknown.removed, [first]);
  assert.match(unknown.left[0].why, /^Git no longer knows this folder, .*\.gone-R-/);
  assert.equal(readFileSync(join(aside(edited), 'mine.txt'), 'utf8'), 'Not saved\n');
  // Nothing goes by itself once they say so.
  f.cli('tune', '--tidy-after', '0');
  assert.match(f.run('init', '--project', 'demo', '--tidy-after', '5').stderr, /tune --tidy-after/);
});

test('A delivery that waits for the deployment of another one can be stopped', async (t) => {
  const f = start(t, 'apart');
  const main = f.remote();
  f.rule();
  f.cli('admin', 'update-project', 'demo', '--parallel', '2');
  const ship = ['--merge', 'push', '--deploy', gated(f.tmp), '--accept'];
  f.cli('init', '--project', 'demo', '--check', 'node --check answer.cjs', ...ship);
  const note = (n) => {
    const wants = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`];
    return f.cli('ticket', 'Note ' + n, ...wants, '--start', '--background').id;
  };
  const first = note(1);
  await until(() => existsSync(join(f.tmp, 'began')), 'the deployment');
  const next = note(2);
  const landed = () => f.git('ls-tree', '--name-only', main()).includes('note2.txt');
  await until(landed, 'the next delivery on its base');
  await pause(500);
  f.run('stop', next);
  await until(() => !existsSync(marker(f, next)), 'the end of its job');
  assert.deepEqual([f.get(next).state, f.get(next).point.step], ['paused', 'landing']);
  assert.equal(f.get(first).state, 'landing');
  writeFileSync(join(f.tmp, 'gate'), '');
  await until(() => f.get(first).state === 'delivered', 'the end of the deployment');
  assert.equal(f.cli('go', next).state, 'delivered');
});

test('Work pushed by someone else is taken in before the next delivery', (t) => {
  const f = start(t);
  const main = f.remote();
  f.rule();
  f.cli('init', '--project', 'demo', '--merge', 'push');
  execFileSync('/bin/sh', ['-c', f.colleague('other.txt', 'theirs')]);
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered');
  f.git('fetch', '-q', 'origin');
  assert.equal(f.git('show', 'origin/main:other.txt'), 'theirs');
  assert.match(f.git('show', 'origin/main:answer.cjs'), /42/);
  assert.deepEqual(ticket.evidence.files, ['answer.cjs']);
  assert.equal(main(), f.git('rev-parse', 'origin/main'));
});

test('What lands during the checks of a ticket is taken in, without another session', (t) => {
  const f = start(t);
  const main = f.remote();
  f.rule();
  const check = f.colleague('other.txt', 'theirs') + ' && node --check answer.cjs';
  const ready = join(f.tmp, 'ready');
  const commands = ['--regression', check, '--prepare', `echo x >> '${ready}'`, '--trusted', '--accept'];
  f.cli('init', '--project', 'demo', '--merge', 'push', ...commands);
  // The history is read in the language of its reader, not of this device.
  f.env.RELAIS_LANG = 'fr';
  const ticket = f.draft('--start');
  f.env.RELAIS_LANG = 'en';
  assert.equal(ticket.state, 'delivered');
  assert.match(f.run('show', ticket.id).stdout, /The base advanced: it is merged here/);
  assert.match(f.run('show', ticket.id, '--lang', 'fr').stdout, /La base a avancé : elle est fusionnée/);
  assert.equal(main(), ticket.evidence.sha);
  assert.equal(f.git('show', main() + ':other.txt'), 'theirs');
  assert.match(f.git('show', main() + ':answer.cjs'), /42/);
  // The branch of this machine has what the remote has, and never went ahead.
  assert.equal(f.git('rev-parse', 'relais/demo/integration'), main());
  assert.deepEqual(f.roles(ticket.id), ['worker']);
  // What the new base needs is installed before the checks run on it.
  assert.equal(readFileSync(ready, 'utf8'), 'x\nx\n');
  assert.equal(f.said(ticket.id).filter((s) => s.startsWith('refresh')).length, 1);
  assert.equal(f.said(ticket.id).filter((s) => s.startsWith('incident')).length, 0);
});

test('What lands during the checks and does not merge alone goes back to the session', (t) => {
  const f = start(t);
  const main = f.remote();
  f.rule();
  const check = f.colleague('answer.cjs', 'module.exports = 41') + ' && node --check answer.cjs';
  f.cli('init', '--project', 'demo', '--merge', 'push', '--regression', check, '--trusted', '--accept');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.equal(main(), ticket.evidence.sha);
  assert.match(f.git('log', '--format=%s', main()), /^Theirs$/m);
  assert.match(f.git('show', main() + ':answer.cjs'), /42/);
  const runs = f.cli('runs', ticket.id);
  assert.deepEqual(
    runs.map((r) => [r.role, r.resume]),
    [
      ['worker', false],
      ['worker', true],
    ],
  );
});

test('A conflict that leaves no mark in the files goes back to the session too', (t) => {
  const f = start(t);
  const main = f.remote();
  f.rule();
  // Someone removes the file before the session has changed it.
  const removed = ['--prepare', f.colleague('answer.cjs'), '--trusted', '--accept'];
  f.cli('init', '--project', 'demo', '--merge', 'push', ...removed);
  f.env.FAKE_CLAUDE_RECORD = join(f.tmp, 'seen');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.deepEqual(
    f.cli('runs', ticket.id).map((r) => r.resume),
    [false, true],
  );
  const told = readFileSync(join(f.tmp, 'seen.worker.json'), 'utf8');
  assert.match(told, /settle the conflicts in answer\.cjs/);
  assert.match(f.git('show', main() + ':answer.cjs'), /42/);
});

for (const [first, ...more] of [['at once'], ['after a question', 'echo ask > mode.txt']])
  test(`A project is prepared again once the session has settled a conflict ${first}, not before`, (t) => {
    const f = start(t);
    f.remote();
    const log = join(f.tmp, 'prepared');
    const prepare = ['--prepare', `grep -c '<<<<' answer.cjs >> '${log}' || true`];
    f.cli('init', '--project', 'demo', '--merge', 'push', ...prepare, '--trusted', '--accept');
    const { id, state } = f.draft('--start');
    assert.equal(state, 'approval');
    f.cli('correct', id, 'Say why');
    const push = f.colleague('answer.cjs', 'module.exports = 41', ...more);
    execFileSync('/bin/sh', ['-c', push]);
    let back = f.cli('go', id);
    if (more.length) {
      // What it was settling is saved as it stands, with its marks.
      assert.equal(back.state, 'waiting');
      back = f.cli('answer', id, '1', '--start');
    }
    assert.equal(back.state, 'approval');
    assert.match(f.git('show', back.evidence.sha + ':answer.cjs'), /42/);
    assert.equal(readFileSync(log, 'utf8'), '0\n0\n');
  });

test('Commits that were never pushed stay here once the remote has others', (t) => {
  const f = start(t);
  const main = f.remote();
  f.rule();
  f.cli('init', '--project', 'demo', '--merge', 'push');
  execFileSync('/bin/sh', ['-c', f.colleague('other.txt', 'theirs')]);
  writeFileSync(join(f.cwd, 'mine.txt'), 'Not pushed\n');
  f.git('add', '.');
  f.git('commit', '-qm', 'Mine');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.equal(main(), ticket.evidence.sha);
  const files = f.git('ls-tree', '--name-only', main()).split('\n');
  assert.deepEqual([files.includes('other.txt'), files.includes('mine.txt')], [true, false]);
  assert.equal(f.git('log', '-1', '--format=%s'), 'Mine');
});

test('What someone takes back on the base does not return with the next delivery', (t) => {
  const f = start(t, 'apart');
  const main = f.remote();
  f.rule();
  const squash = [
    'git checkout -q -B landing "origin/$RELAIS_BASE"',
    'git merge -q --squash "$RELAIS_COMMIT"',
    'git -c user.name=CI -c user.email=ci@example.test commit -qm Squashed',
    'git push -q origin "HEAD:$RELAIS_BASE"',
    'git checkout -q --detach && git branch -qD landing',
  ].join(' && ');
  const merge = ['--merge', 'push', '--merge-command', squash, '--accept'];
  f.cli('init', '--project', 'demo', '--check', 'node --check answer.cjs', ...merge);
  const deliver = (n) => {
    const name = `note${n}.txt`;
    const { state } = f.cli('ticket', 'Note ' + n, '--criteria', 'Say OK', '--scope', name, '--start');
    assert.equal(state, 'delivered');
  };
  deliver(1);
  execFileSync('/bin/sh', ['-c', f.colleague('note1.txt')]);
  deliver(2);
  f.git('fetch', '-q', 'origin');
  const files = f.git('ls-tree', '--name-only', main()).split('\n');
  assert.deepEqual([files.includes('note1.txt'), files.includes('note2.txt')], [false, true]);
});

test('A report is accepted once a delivery kept here and the base have both moved', (t) => {
  const f = start(t);
  f.rule();
  assert.equal(f.draft('--start').state, 'delivered');
  writeFileSync(join(f.cwd, 'mode.txt'), 'report');
  f.git('-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qam', 'mode');
  assert.equal(f.draft('--proof', 'report', '--topic', 'Next', '--start').state, 'delivered');
});

test('Two tickets worked on side by side are both delivered, read once each', async (t) => {
  for (const sensitive of [false, true]) {
    const f = start(t, 'apart');
    f.rule();
    f.cli('admin', 'update-project', 'demo', '--parallel', '2');
    // Neither check ends before the other ticket has begun its own: both stand
    // on the same base, that the first one to land moves.
    const meet = [
      `for f in note*.txt; do : > '${f.tmp}/met-'"$f"; done`,
      'n=0',
      `while [ $(ls '${f.tmp}' | grep -c '^met-note[12]') -lt 2 ] && [ $n -lt 150 ]`,
      'do sleep 0.1; n=$((n+1)); done',
      'node --check answer.cjs',
    ].join('; ');
    const check = ['--check', 'node --check answer.cjs', '--regression', meet];
    const auto = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
    f.cli(
      'init',
      '--project',
      'demo',
      ...check,
      ...auto,
      ...(sensitive ? ['--sensitive', '*.txt'] : []),
    );
    const ids = [1, 2].map(
      (n) => f.cli('ticket', 'Note ' + n, '--criteria', 'Say OK', '--scope', `note${n}.txt`).id,
    );
    for (const id of ids) f.cli('launch', id);
    const run = f.service();
    const done = () => ids.every((id) => f.get(id).state === 'delivered');
    await until(done, 'both deliveries · ' + run.log(), 40000);
    for (const n of [1, 2]) assert.equal(f.git('show', `relais/demo/integration:note${n}.txt`), 'OK');
    // The second one is checked again on what the first one has left. A review
    // holds for the same change on another base.
    const roles = sensitive ? ['worker', 'review'] : ['worker'];
    for (const id of ids) assert.deepEqual(f.roles(id), roles);
    const of = (word) => ids.flatMap((id) => f.said(id).filter((s) => s.startsWith(word)));
    assert.equal(of('refresh').length, 1);
    assert.equal(of('incident').length, 0);
    assert.equal(of('review').filter((s) => /Given on commit/.test(s)).length, sensitive ? 1 : 0);
  }
});

const forge = (f, delivery, vars = {}) => {
  const programs = join(f.tmp, 'cli'),
    file = join(f.tmp, 'request.json');
  mkdirSync(programs);
  symlinkSync(
    resolve('tests/fixtures/forge.mjs'),
    join(programs, delivery === 'github' ? 'gh' : 'glab'),
  );
  Object.assign(f.env, {
    PATH: programs + ':' + f.env.PATH,
    RELAIS_FORGE_FILE: file,
    RELAIS_TEST_FORGE_MS: '30',
    ...vars,
  });
  const request = () => JSON.parse(readFileSync(file, 'utf8'));
  // How the host is from now on, or as usual.
  request.host = (mood) => {
    if (mood) writeFileSync(file + '.host', mood);
    else rmSync(file + '.host');
  };
  // How many times it has refused to answer, or has reported no check.
  request.count = (what = 'missed') =>
    existsSync(file + '.' + what) ? readFileSync(file + '.' + what, 'utf8').length : 0;
  return request;
};
// Someone merges the only request there is on its host.
const accepts = (f) => {
  const heads = f.git('ls-remote', '--heads', 'origin').split('\n');
  const [sha, ref] = heads.find((line) => !line.endsWith('/main')).split('\t');
  const branch = ref.replace('refs/heads/', '');
  const merge = ['pr', 'merge', branch, '--match-head-commit', sha];
  execFileSync('gh', merge, { cwd: f.cwd, env: f.env });
  return branch;
};
for (const delivery of ['github', 'gitlab'])
  test(delivery + ' · a request is merged once its checks have passed, then deployed', (t) => {
    const f = start(t);
    const main = f.remote(),
      request = forge(f, delivery, { RELAIS_FORGE_PENDING: '3' });
    const proof = join(f.tmp, 'deployed');
    f.rule();
    const ship = ['--merge', 'squash', '--deploy', `git log -1 --format=%s > '${proof}'`, '--accept'];
    f.cli('init', '--project', 'demo', '--delivery', delivery, '--sensitive', '*.cjs', ...ship);
    const ticket = f.draft('--start');
    assert.equal(ticket.state, 'delivered');
    assert.equal(ticket.link, request().url);
    // Reviewed and approved by the rule: no draft that a person has to lift.
    assert.equal(request().draft, false);
    assert.equal(request().pending, 0);
    assert.ok(request().how.includes('--squash'));
    assert.equal(main(), request().commit);
    assert.equal(readFileSync(proof, 'utf8').trim(), 'Merged');
    assert.deepEqual(
      ticket.milestones.map((m) => [m.stage, m.reference]),
      [['deployed', request().commit.slice(0, 12)]],
    );
    // The next ticket starts from what the host has merged.
    const next = f.draft('--topic', 'Next', '--start');
    assert.notEqual(next.state, 'paused');
  });

// Squashes the commit on its base. The host of its request never says so.
const SQUASH =
  'git push -q origin "$(git commit-tree "$RELAIS_COMMIT:" -p "$(git rev-parse "origin/$RELAIS_BASE")" -m Squashed):refs/heads/$RELAIS_BASE"';

test('A request merged by the command of the project closes the ticket, even if the host does not say so', (t) => {
  const f = start(t);
  const main = f.remote(),
    request = forge(f, 'github');
  f.rule();
  const ship = ['--merge', 'squash', '--merge-command', SQUASH, '--accept'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', ...ship);
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.equal(request().status, 'active');
  f.git('fetch', '-q', 'origin');
  assert.equal(f.git('log', '-1', '--format=%s', main()), 'Squashed');
  assert.match(f.git('show', 'origin/main:answer.cjs'), /42/);
});

test('A project whose deployment has failed does not run its own merge again', (t) => {
  const f = start(t);
  f.remote();
  forge(f, 'github');
  f.rule();
  const flag = join(f.tmp, 'ready');
  const own = ['--merge', 'squash', '--merge-command', SQUASH, '--deploy', `test -e '${flag}'`];
  f.cli('init', '--project', 'demo', '--delivery', 'github', ...own, '--accept');
  const { stderr } = f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.match(stderr, /Deployment failed/);
  const [{ id }] = f.cli('status').tickets;
  writeFileSync(flag, '');
  assert.equal(f.cli('sync', id).state, 'delivered');
  f.git('fetch', '-q', 'origin');
  assert.equal(f.git('log', '--format=%s', 'origin/main'), 'Squashed\nInitial');
});

test('A failed pipeline merges nothing and pauses the ticket', (t) => {
  const f = start(t);
  const main = f.remote();
  forge(f, 'github', { RELAIS_FORGE_PENDING: '1', RELAIS_FORGE_STATUS: 'red' });
  f.rule();
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash');
  const before = main();
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'paused');
  assert.match(ticket.point.text, /Pipeline failed/);
  assert.equal(main(), before);
});

test('A pipeline that fails after a refused review pauses the ticket too, and opens no session', (t) => {
  const f = start(t, 'reject-once');
  f.remote();
  forge(f, 'github', { RELAIS_FORGE_STATUS: 'red' });
  f.rule();
  const delivery = ['--delivery', 'github', '--merge', 'squash'];
  f.cli('init', '--project', 'demo', '--review', 'always', ...delivery);
  const { id, state, point } = f.draft('--start');
  assert.deepEqual(f.roles(id), ['worker', 'review', 'worker', 'review']);
  assert.equal(state, 'paused');
  assert.match(point.text, /Pipeline failed/);
});

// A request that Relais watches: the checks of its host pass once the test says
// so. Its deployment leaves a trace, once it has waited for what the test wants.
const begins = (f) => f.draft('--start', '--background');
const watched = async (t, { wait = () => ':', own = () => [], vars = {}, begin = begins } = {}) => {
  const f = start(t);
  const main = f.remote(),
    request = forge(f, 'github', { RELAIS_FORGE_PENDING: '100000', ...vars });
  const proof = join(f.tmp, 'deployed');
  f.rule();
  const ship = ['--merge', 'squash', '--deploy', `${wait(f.tmp)}; : > '${proof}'`, '--accept'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', ...ship, ...own(f.tmp));
  const { id } = begin(f);
  await until(() => f.get(id).link, 'a published request');
  const base = main();
  // Nothing was merged, nor deployed.
  const untouched = () => {
    assert.deepEqual([request().status, main(), existsSync(proof)], ['active', base, false]);
  };
  return { f, id, request, proof, untouched };
};

test('A request sent back while Relais watches it is not merged, and its correction starts at once', async (t) => {
  const { f, id, request, untouched } = await watched(t);
  const { state, lastAnswer } = f.cli('sync', id, '--retry', '--reason', 'Say why');
  assert.deepEqual([state, lastAnswer], ['paused', 'Say why']);
  // Nothing else works on it here any more.
  f.cli('go', id, '--manual');
  assert.equal(f.get(id).state, 'working');
  request.host('green');
  await pause(1000);
  untouched();
});

for (const [how, state] of [
  ['retire', 'retired'],
  ['release', 'open'],
])
  test(`A request whose ticket is given up here is no longer watched · ${how}`, async (t) => {
    const { f, id, request, untouched } = await watched(t);
    assert.equal(f.cli(how, id).state, state);
    assert.equal(existsSync(marker(f, id)), false);
    request.host('green');
    await pause(1000);
    untouched();
  });

// What the tool of a host says without a network.
const AWAY = 'error connecting to api.github.com';

test('A watch outlasts a host that is out of reach for a while', async (t) => {
  const { f, id, request, proof } = await watched(t);
  request.host(AWAY);
  const waits = () => f.get(id).point.until;
  await until(() => request.count() > 12 || !waits(), 'an outage that lasts');
  assert.ok(waits(), f.get(id).point.text);
  request.host('green');
  await until(() => f.get(id).state === 'delivered', 'the merge');
  assert.ok(existsSync(proof));
});

test('A host that is out of reach when the service starts is waited for', async (t) => {
  const { f, id, request } = await watched(t);
  f.run('stop', id);
  await until(() => !existsSync(marker(f, id)), 'the end of its watch');
  request.host(AWAY);
  const run = f.service();
  await until(
    () => request.count(),
    () => 'a first look · ' + run.log(),
  );
  await pause(500);
  request.host('green');
  await until(
    () => f.get(id).state === 'delivered',
    () => 'the merge · ' + run.log(),
  );
});

// Someone gives the folder of the project another place.
const move = (f) => {
  const old = f.cwd;
  f.cwd = join(f.tmp, 'moved');
  renameSync(old, f.cwd);
  return old;
};

test('A request watched when its folder moves is watched again from the new one', async (t) => {
  const { f, id, request, proof } = await watched(t);
  await until(() => waits(f, id), 'its watch');
  const run = f.service();
  const old = move(f);
  await until(() => !existsSync(marker(f, id)), 'the end of its watch');
  await pause(1000);
  // That leaves nothing to a person.
  const { point } = f.get(id);
  assert.ok(point.until, point.text);
  assert.equal(f.cli('init')[0].was, old);
  await until(
    () => waits(f, id),
    () => 'its watch from there · ' + run.log(),
  );
  request.host('green');
  await until(
    () => f.get(id).state === 'delivered',
    () => 'the merge · ' + run.log(),
  );
  assert.ok(existsSync(proof));
});

test('A folder that moves while an agent works there is linked again once it has stopped', async (t) => {
  const f = start(t);
  f.rule();
  const [id, free] = await held(f, 'worker');
  const old = move(f);
  const busy = `${id} is at work. Wait for its end, or stop it: claude-relais stop ${id}`;
  assert.ok(f.run('init').stderr.includes(busy));
  f.cli('stop', id);
  free();
  await until(() => !existsSync(marker(f, id)), 'the end of its job');
  assert.equal(f.get(id).state, 'paused');
  assert.equal(f.cli('init')[0].was, old);
  const done = f.cli('go', id);
  assert.equal(done.state, 'delivered', JSON.stringify(done.point));
});

test('The service waits for the new folder of a project that has moved', async (t) => {
  const f = start(t);
  f.rule();
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '50');
  const { id } = f.draft();
  f.cli('launch', id);
  const old = move(f);
  const run = f.service();
  const away = `demo is linked to ${old}, which is not there.`;
  await until(
    () => run.log().includes(away),
    () => 'the reason · ' + run.log(),
  );
  // It looks again after two seconds, and says it once.
  await pause(3000);
  assert.equal(run.log().split(away).length, 2);
  assert.deepEqual([f.get(id).state, f.get(id).attempts], ['open', 0]);
  // No work of its own tells this clone from another one: it is named.
  f.cli('init', '--project', 'demo');
  await until(
    () => f.get(id).state === 'delivered',
    () => 'its turn · ' + run.log(),
    40000,
  );
});

test('A host that was away has time to report its first check', async (t) => {
  // Without any check, a request is merged after a moment: 1,800 ms here.
  const vars = { RELAIS_TEST_FORGE_MS: '300' };
  const { f, id, request, untouched } = await watched(t, { vars });
  request.host(AWAY);
  await until(() => request.count() >= 6, 'an outage longer than that');
  request.host('unchecked');
  await until(() => request.count('unchecked') > 1, 'two more looks');
  untouched();
  request.host('green');
  await until(() => f.get(id).state === 'delivered', 'the merge');
});

test('Someone who waits for a request is told that its host is out of reach', async (t) => {
  const { f, id, request } = await watched(t);
  f.run('stop', id);
  await until(() => !existsSync(marker(f, id)), 'the end of its watch');
  const command = spawn(bin, ['sync', id], { cwd: f.cwd, env: f.env });
  t.after(() => command.kill());
  let said = '';
  command.stderr.on('data', (d) => (said += d));
  await until(() => existsSync(marker(f, id)), 'the watch of that person');
  request.host(AWAY);
  await until(
    () => command.exitCode !== null,
    () => 'its end · ' + said,
  );
  assert.match(said, /error connecting/);
  const { text, until: last } = f.get(id).point;
  assert.match(text, /error connecting/);
  assert.equal(last, undefined);
});

for (const restarts of [false, true]) {
  const then = restarts ? 'then merges after a restart' : 'then merges when there is one';
  test(`A host that wants a sign-in says so to a person once it lasts, ${then}`, async (t) => {
    const { f, id, request } = await watched(t, { vars: { RELAIS_TEST_FORGE_MS: '300' } });
    request.host('HTTP 401: Bad credentials');
    const waits = () => f.get(id).point.until;
    await pause(3500);
    assert.ok(waits(), f.get(id).point.text);
    await until(() => !waits(), 'the word to a person');
    assert.match(f.get(id).point.text, /Bad credentials/);
    if (restarts) {
      f.run('stop', id);
      await until(() => !existsSync(marker(f, id)), 'the end of its watch');
      f.service();
    }
    request.host('green');
    await until(
      () => f.get(id).state === 'delivered',
      () => 'the merge · ' + f.get(id).point?.text,
    );
  });
}

test('A sign-in that is missing for a moment is said to nobody, however often', async (t) => {
  const { f, id, request } = await watched(t, { vars: { RELAIS_TEST_FORGE_MS: '300' } });
  for (const _ of [1, 2]) {
    const before = request.count();
    request.host('HTTP 401: Bad credentials');
    // Each look asks twice.
    await until(() => request.count() > before + 7, 'some refusals');
    const { pending } = request();
    request.host();
    await until(() => request().pending < pending, 'an answer');
  }
  const { point } = f.get(id);
  assert.ok(point.until, point.text);
});

for (const merge of ['person', 'squash'])
  test(`A request whose host wants a sign-in is opened once there is one · ${merge}`, async (t) => {
    const f = start(t);
    f.remote();
    const request = forge(f, 'github', { RELAIS_TEST_RETRY_MS: '1500' });
    f.rule();
    const auto = ['--merge', merge, '--auto-start', '--day-budget', '50'];
    f.cli('init', '--project', 'demo', '--delivery', 'github', ...auto);
    request.host('HTTP 401: Bad credentials');
    const { id } = f.draft();
    f.cli('launch', id);
    const run = f.service();
    const wait = (check, what) => until(check, () => what + ' · ' + run.log(), 40000);
    await wait(() => ended(f, id, 'Bad credentials') > 4, 'more tries than an outage has');
    assert.equal(f.get(id).state, 'paused');
    request.host();
    await wait(() => f.get(id).state === (merge === 'person' ? 'approval' : 'delivered'), 'the request');
    assert.equal(f.get(id).link, request().url);
    assert.deepEqual(
      [times(f, id, 'incident'), times(f, id, 'resume'), f.roles(id)],
      [1, 1, ['worker']],
    );
  });

// A request is merged, and Git wants a sign-in before its deployment.
const merging = async (t, merge) => {
  const f = start(t);
  f.remote();
  const keys = guarded(f);
  forge(f, 'github', { RELAIS_FORGE_PENDING: '100000' });
  f.rule();
  const proof = join(f.tmp, 'deployed');
  const ship = ['--merge', merge, '--deploy', `: > '${proof}'`, '--accept'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', ...ship);
  const { id } = f.draft('--start', '--background');
  await until(() => f.get(id).link, 'a published request');
  f.run('stop', id);
  await until(() => !existsSync(marker(f, id)), 'the end of its watch');
  accepts(f);
  keys.lose();
  const run = f.service();
  await until(
    () => f.get(id).point.text.includes(UNSIGNED),
    () => 'the word to a person · ' + run.log(),
  );
  return { f, id, keys, deployed: () => existsSync(proof) };
};
for (const merge of ['person', 'squash'])
  test(`A merged request is deployed once this machine is signed in for Git too · ${merge}`, async (t) => {
    const { f, id, keys, deployed } = await merging(t, merge);
    await pause(1500);
    assert.deepEqual([times(f, id, 'note'), deployed()], [1, false]);
    keys.find();
    await until(
      () => f.get(id).state === 'delivered',
      () => 'the deployment · ' + f.get(id).point?.text,
    );
    assert.ok(deployed());
  });

test('A ticket given up while its deployment waits for a sign-in is not deployed', async (t) => {
  const { f, id, keys, deployed } = await merging(t, 'squash');
  assert.equal(f.cli('retire', id).state, 'retired');
  assert.equal(existsSync(marker(f, id)), false);
  keys.find();
  await pause(1500);
  assert.equal(deployed(), false);
});

test('A merge whose answer is lost on the way still closes its ticket', (t) => {
  const f = start(t);
  const main = f.remote(),
    request = forge(f, 'github', { RELAIS_FORGE_LOST: 'An answer in other words' });
  f.rule();
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash');
  assert.equal(f.draft('--start').state, 'delivered');
  assert.equal(main(), request().commit);
});

test('A merge that its host asks to try again is tried again', async (t) => {
  const { f, id, request } = await watched(t);
  request.host('busy');
  await until(() => request.count() > 1, 'a second try');
  assert.ok(f.get(id).point.until, f.get(id).point.text);
  request.host('green');
  await until(() => f.get(id).state === 'delivered', 'the merge');
});

// A command that says when it begins, then waits for the word of the test.
const gated = (tmp) => `: > '${tmp}/began'; until [ -e '${tmp}/gate' ]; do sleep 0.05; done`;

test('A request sent back while the project merges it is not deployed', async (t) => {
  const own = (tmp) => ['--merge-command', `${gated(tmp)}; ${SQUASH}`];
  const { f, id, request, proof } = await watched(t, { own });
  request.host('green');
  await until(() => existsSync(join(f.tmp, 'began')), 'the merge');
  assert.equal(f.cli('sync', id, '--retry', '--reason', 'Say why').state, 'paused');
  writeFileSync(join(f.tmp, 'gate'), '');
  await until(() => !existsSync(marker(f, id)), 'the end of its watch');
  assert.deepEqual([f.get(id).state, existsSync(proof)], ['paused', false]);
});

test('Requests that a project merges itself are merged one at a time', async (t) => {
  const f = start(t, 'apart');
  const main = f.remote(),
    request = forge(f, 'github', { RELAIS_FORGE_PENDING: '100000' });
  f.rule();
  const busy = join(f.tmp, 'busy');
  const tree = '$(git merge-tree --write-tree "origin/$RELAIS_BASE" "$RELAIS_COMMIT")';
  const commit = `$(git commit-tree "${tree}" -p "origin/$RELAIS_BASE" -m Squashed)`;
  const push = `git push -q origin "${commit}:refs/heads/$RELAIS_BASE"`;
  const own = ['--merge-command', `mkdir '${busy}' && sleep 0.5 && ${push} && rmdir '${busy}'`];
  const check = ['--check', 'node --check answer.cjs', '--accept'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash', ...own, ...check);
  const ids = [];
  for (const n of [1, 2]) {
    const wants = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`];
    const { id } = f.cli('ticket', 'Note ' + n, ...wants, '--start', '--background');
    await until(() => f.get(id).link, 'a published request');
    ids.push(id);
  }
  request.host('green');
  await until(
    () => ids.every((id) => f.get(id).state === 'delivered'),
    () => 'both merges · ' + ids.map((id) => f.get(id).point?.text).join(' · '),
  );
  for (const n of [1, 2]) assert.equal(f.git('show', `${main()}:note${n}.txt`), 'OK');
});

for (const [by, ...own] of [['its host'], ['the project', '--merge-command', SQUASH]])
  test(`A request sent back too late does not cut its deployment short · merged by ${by}`, async (t) => {
    const { f, id, request, proof } = await watched(t, { wait: gated, own: () => own });
    request.host('green');
    await until(() => existsSync(join(f.tmp, 'began')), 'the deployment');
    const late = f.run('sync', id, '--retry', '--reason', 'Say why').stderr;
    assert.match(late, /already running here/);
    writeFileSync(join(f.tmp, 'gate'), '');
    await until(() => f.get(id).state === 'delivered', 'the end of its deployment');
    assert.ok(existsSync(proof));
  });

for (const merge of ['squash', 'person'])
  test(`A request asks nothing of anyone while its deployment lasts, be it cut · ${merge}`, async (t) => {
    const own = () => ['--merge', merge, '--deploy-timeout', '14400'];
    const wait = (tmp) => `echo try >> '${tmp}/tries'; ${gated(tmp)}`;
    const vars = { RELAIS_TEST_LOOK_MS: '500' };
    const { f, id, request, proof } = await watched(t, { wait, own, vars });
    let run = f.service();
    if (merge === 'person') accepts(f);
    else request.host('green');
    const tries = () => readFileSync(join(f.tmp, 'tries'), 'utf8').split('\n').length - 1;
    const said = () => f.said(id).filter((e) => e === 'note · Merged. Deployment under way.').length;
    const begins = async (n) => {
      await until(
        () => existsSync(join(f.tmp, 'tries')) && tries() === n,
        () => 'deployment ' + n + ' · ' + run.log(),
      );
      const { state, point } = f.get(id);
      assert.deepEqual([state, point.text], ['approval', 'Merged. Deployment under way.']);
      // After the one that may run before it, its own.
      assert.ok(point.until > Date.now() + 8 * 3600_000, String(point.until - Date.now()));
      assert.deepEqual([said(), f.cli('inbox').total], [1, 0]);
      assert.match(f.run('show', id).stdout, /Merged\. Deployment under way\./);
    };
    await begins(1);
    // The machine goes down with the service and the job.
    run.child.kill('SIGKILL');
    const { pid } = JSON.parse(readFileSync(marker(f, id), 'utf8'));
    process.kill(pid, 'SIGKILL');
    run = f.service();
    await begins(2);
    writeFileSync(join(f.tmp, 'gate'), '');
    await until(
      () => f.get(id).state === 'delivered',
      () => 'the end of the deployment · ' + run.log(),
    );
    assert.ok(existsSync(proof));
  });

for (const [merge, older] of [['squash'], ['person'], ['squash', 'in an older store']])
  test(`A deployment that a person stops waits for them · ${older ?? merge}`, async (t) => {
    const own = () => ['--merge', merge];
    const wait = (tmp) => `echo try >> '${tmp}/tries'; ${gated(tmp)}`;
    const vars = { RELAIS_TEST_LOOK_MS: '500' };
    const { f, id, request, proof } = await watched(t, { wait, own, vars });
    const run = f.service();
    if (merge === 'person') accepts(f);
    else request.host('green');
    await until(
      () => existsSync(join(f.tmp, 'began')),
      () => 'the deployment · ' + run.log(),
    );
    if (older) {
      // It does not tell a deployment from the watch before it.
      const db = new DatabaseSync(join(f.dir, 'profiles', 'local', 'store.sqlite'));
      db.exec('PRAGMA busy_timeout=5000');
      const text = "UPDATE tickets SET rev=rev+1,data=json_set(data,'$.point.text',?) WHERE id=?";
      assert.equal(db.prepare(text).run('Check the merge on the Git host', id).changes, 1);
      db.close();
    }
    const { point } = f.cli('stop', id);
    const text = 'Deployment stopped. To start it again: claude-relais sync ' + id;
    assert.deepEqual([point.text, point.until], [text, undefined]);
    await until(() => !existsSync(marker(f, id)), 'the end of its job');
    await pause(1500);
    const tries = () => readFileSync(join(f.tmp, 'tries'), 'utf8').split('\n').length - 1;
    assert.deepEqual([tries(), f.cli('inbox').total, existsSync(proof)], [1, 1, false]);
    assert.equal(f.get(id).point.text, text);
    writeFileSync(join(f.tmp, 'gate'), '');
    assert.equal(f.cli('sync', id).state, 'delivered');
    assert.deepEqual([tries(), existsSync(proof)], [2, true]);
  });

test('A deployment that a person stops as it begins waits for them too', async (t) => {
  const { f, id, request, proof } = await watched(t, { vars: { RELAIS_TEST_LOOK_MS: '500' } });
  // Git is slow to answer once the request is merged.
  const slow = join(f.tmp, 'slow');
  const lines = [
    '#!/bin/sh',
    `if grep -q '"paid": *true' '${marker(f, id)}'; then ${gated(f.tmp)}; fi`,
    'exec git-upload-pack "$@"',
  ];
  writeFileSync(slow, lines.join('\n') + '\n', { mode: 0o755 });
  f.git('config', 'remote.origin.uploadpack', slow);
  const run = f.service();
  request.host('green');
  await until(
    () => existsSync(join(f.tmp, 'began')),
    () => 'the last look at the base · ' + run.log(),
  );
  const text = 'Deployment stopped. To start it again: claude-relais sync ' + id;
  assert.equal(f.cli('stop', id).point.text, text);
  writeFileSync(join(f.tmp, 'gate'), '');
  await until(() => !existsSync(marker(f, id)), 'the end of its job');
  await pause(1500);
  assert.deepEqual([f.get(id).point?.text, existsSync(proof)], [text, false]);
  assert.equal(f.cli('sync', id).state, 'delivered');
  assert.ok(existsSync(proof));
});

test('A request that conflicts with what landed since goes back to its session, then is merged', async (t) => {
  const f = start(t);
  const main = f.remote(),
    request = forge(f, 'github', { RELAIS_FORGE_PENDING: '100000' });
  f.rule();
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash');
  const push = f.colleague('answer.cjs', 'module.exports = 41');
  const { id } = f.draft('--start', '--background');
  await until(() => f.get(id).link, 'a published request');
  execFileSync('/bin/sh', ['-c', push]);
  // The checks of the host pass. Its file may be read while it is written.
  const green = () => {
    try {
      const now = request();
      if (now.pending) writeFileSync(f.env.RELAIS_FORGE_FILE, JSON.stringify({ ...now, pending: 0 }));
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
    }
  };
  await until(() => (green(), f.get(id).state === 'delivered'), 'the merge', 40000);
  assert.deepEqual(f.roles(id), ['worker', 'worker']);
  assert.equal(main(), request().commit);
  assert.match(f.git('show', main() + ':answer.cjs'), /42/);
});

for (const [how, begin] of [
  ['this ticket', begins],
  [
    'the next ticket of their list',
    (f) => {
      const ticket = f.draft();
      f.cli('launch', ticket.id);
      f.cli('go', '--background');
      return ticket;
    },
  ],
])
  test(`Such a request goes on even on a full machine, once a person has started ${how}`, async (t) => {
    const { f, id, request } = await watched(t, { begin });
    await until(() => waits(f, id), 'its watch');
    f.cli('tune', '--max-runs', '1');
    f.cli('admin', 'update-project', 'demo', '--parallel', '2');
    const note = (...args) =>
      f.cli('ticket', 'Write a note', '--criteria', 'It says OK', '--scope', 'note.txt', ...args);
    // Another agent has its place by now.
    const [next, go] = await held(f, 'worker', note);
    execFileSync('/bin/sh', ['-c', f.colleague('answer.cjs', 'module.exports = 41')]);
    request.host('green');
    await until(() => f.get(id).state === 'delivered', 'the merge', 40000);
    assert.deepEqual([f.roles(id), f.get(next).state], [['worker', 'worker'], 'working']);
    go();
    await until(() => !existsSync(marker(f, next)), 'the end of the other one');
  });

for (const [then, stopped, noted, places = '3'] of [
  ['goes on after it', false],
  ['goes on after it, with the note it was given', false, true],
  ['goes on after it, on a machine with a single place', false, false, '1'],
  ['stays there once a person has stopped it', true],
])
  test(`A request that conflicts while another ticket has the place ${then}`, async (t) => {
    const f = start(t, 'apart');
    const main = f.remote(),
      request = forge(f, 'github', { RELAIS_FORGE_PENDING: '100000' });
    f.rule();
    const [began, gate] = ['began', 'gate'].map((name) => join(f.tmp, name));
    // While the gate is closed, the checks last. They then fail.
    const held = `: > '${began}'; while [ -e '${gate}' ]; do sleep 0.1; done; exit 1`;
    const check = `node --check answer.cjs && if [ -e '${gate}' ]; then ${held}; fi`;
    const auto = ['--auto-start', '--day-budget', '50', '--trusted', '--accept'];
    const merge = ['--delivery', 'github', '--merge', 'squash'];
    f.cli('init', '--project', 'demo', ...merge, '--check', check, ...auto);
    f.cli('tune', '--max-runs', places);
    const note = (n) =>
      f.cli('ticket', 'Note ' + n, '--criteria', 'Say OK', '--scope', `note${n}.txt`).id;
    const [first, next] = [note(1), note(2)];
    f.cli('launch', first);
    f.service();
    await until(() => f.get(first).link, 'the request');
    writeFileSync(gate, '');
    f.cli('launch', next);
    await until(() => existsSync(began), 'the other ticket');
    execFileSync('/bin/sh', ['-c', f.colleague('note1.txt', 'theirs')]);
    // The checks of the host pass. Its file may be read while it is written.
    const green = () => {
      try {
        const now = request();
        if (now.pending) writeFileSync(f.env.RELAIS_FORGE_FILE, JSON.stringify({ ...now, pending: 0 }));
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
      }
    };
    await until(() => (green(), f.get(first).state === 'paused'), 'the conflict');
    const job = join(f.dir, 'profiles', 'local', 'jobs', first, 'running.json');
    await until(() => !existsSync(job), 'the end of its job');
    assert.equal(f.get(next).state, 'working');
    if (stopped) {
      const said = f.cli('stop', first);
      assert.deepEqual([said.state, said.started], ['paused', false]);
      rmSync(gate);
      await until(() => f.get(next).state !== 'working', 'the end of the other one', 40000);
      await pause(1500);
      return assert.equal(f.get(first).state, 'paused');
    }
    if (noted) f.cli('note', first, 'Keep what they wrote too');
    rmSync(gate);
    await until(() => (green(), f.get(first).state === 'delivered'), 'the merge', 40000);
    assert.equal(f.git('show', main() + ':note1.txt'), 'OK');
  });

test('A request a person approved goes out as they read it, whatever landed meanwhile', (t) => {
  const f = start(t);
  const main = f.remote();
  forge(f, 'github', { RELAIS_FORGE_DOWN: '1' });
  f.cli('init', '--project', 'demo', '--delivery', 'github');
  const { id, state, evidence } = f.draft('--start');
  assert.equal(state, 'approval');
  const base = main();
  execFileSync('/bin/sh', ['-c', f.colleague('other.txt', 'theirs')]);
  f.git('fetch', '-q', 'origin');
  f.cli('approve', id, '--commit', evidence.sha);
  // The host takes the branch, then opens no request.
  assert.match(f.run('land', id).stderr, /No answer from the host/);
  delete f.env.RELAIS_FORGE_DOWN;
  const there = join(f.tmp, 'colleague');
  writeFileSync(join(there, 'more.txt'), 'theirs\n');
  const who = ['-c', 'user.name=C', '-c', 'user.email=c@localhost'];
  for (const args of [
    ['add', '.'],
    [...who, 'commit', '-qm', 'More'],
    ['push', '-q', 'origin', 'HEAD:main'],
  ])
    execFileSync('git', args, { cwd: there });
  f.git('fetch', '-q', 'origin');
  const live = f.cli('go', id);
  assert.deepEqual([live.point.kind, live.evidence.sha], ['forge', evidence.sha]);
  assert.deepEqual(f.roles(id), ['worker']);
  // It holds the change alone, on the base that its checks ran on.
  const heads = f.git('ls-remote', '--heads', 'origin').split('\n');
  const [head, ...others] = heads.filter((line) => !line.endsWith('/main'));
  assert.deepEqual(others, []);
  const [sha] = head.split('\t');
  assert.equal(f.git('rev-parse', sha + '^'), base);
  assert.equal(f.git('diff', '--name-only', base, sha), 'answer.cjs');
});

// A request that its person has sent back, or a failed pipeline when Relais
// merges, and that is corrected since. The command that sends the new commit
// out is left to the test.
const resent = (t, merge = 'person') => {
  const f = start(t);
  f.remote();
  const alone = merge !== 'person';
  const request = forge(f, 'github', alone ? { RELAIS_FORGE_STATUS: 'red' } : {});
  if (alone) f.rule();
  const checks = join(f.tmp, 'checks');
  f.count = () => readFileSync(checks, 'utf8').length;
  const check = [
    '--regression',
    `printf . >> '${checks}'; node --check answer.cjs`,
    '--trusted',
    '--accept',
  ];
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', merge, ...check);
  const approve = ({ id, evidence }) => f.cli('approve', id, '--commit', evidence.sha);
  const ticket = f.draft('--start');
  const { id } = ticket;
  if (!alone) {
    approve(ticket);
    f.cli('land', id);
    // Another command sends it back, which this one names.
    assert.match(f.run('correct', id, 'Say why').stderr, /sync ID --retry/);
    f.cli('sync', id, '--retry', '--reason', 'Say why');
  }
  const { worktree } = f.cli('go', id, '--manual');
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42 // The answer\n');
  const finish = ['finish', id, 'Says why'];
  if (!alone) approve(f.cli(...finish));
  return { f, id, request, send: alone ? finish : ['land', id] };
};

test('A corrected request goes out, even if its host takes a moment to show the new commit', (t) => {
  const { f, id, request, send } = resent(t);
  f.env.RELAIS_FORGE_LATE = '4';
  const { point, link } = f.cli(...send);
  assert.deepEqual([point.kind, link], ['forge', request().url]);
  assert.equal(f.cli('sync', id).state, 'open');
});

// Such a request, whose delivery was cut short once its new commit was out. Its
// person has then merged that very commit, and the host has removed the branch.
const byHand = (t, merge) => {
  const { f, id, request, send } = resent(t, merge);
  // The host shows the former commit for too long.
  f.env.RELAIS_FORGE_LATE = '1000';
  assert.match(f.run(...send).stderr, /does not match the expected commit/);
  assert.equal(f.get(id).state, 'paused');
  assert.match(f.run('sync', id).stderr, /go ID/);
  const heads = () => f.git('ls-remote', '--heads', 'origin').split('\n');
  const branch = accepts(f);
  f.git('push', '-q', 'origin', '--delete', branch);
  f.git('fetch', '-q', 'origin');
  return { f, id, request, heads };
};

for (const merge of ['person', 'squash'])
  test(`A request merged by hand while its delivery is cut short closes the ticket · ${merge}`, (t) => {
    const { f, id, request, heads } = byHand(t, merge);
    // Too late for this delivery, a note opens no session.
    f.cli('note', id, 'Also say why');
    const checks = f.count();
    const done = f.cli('go', id);
    assert.deepEqual([done.state, done.delivery], ['delivered', request().url]);
    // Nothing is checked, sent or asked for again.
    assert.deepEqual([f.count(), f.roles(id)], [checks, ['worker']]);
    assert.deepEqual([heads().length, request().status], [1, 'merged']);
  });

for (const silent of ['once', 'for longer'])
  test(`A host that gives no answer ${silent} is not taken for one that has no request`, (t) => {
    const { f, id, request, heads } = byHand(t, 'person');
    // Two looks tell whether it takes a delivery that was cut short.
    f.env.RELAIS_FORGE_SILENT = silent === 'once' ? '3' : '4';
    if (silent !== 'once') {
      // This delivery is for later.
      assert.match(f.run('go', id).stderr, /No answer from the host/);
      assert.equal(f.get(id).state, 'paused');
    }
    const done = f.cli('go', id);
    assert.deepEqual([done.state, done.delivery], ['delivered', request().url]);
    // The branch it has removed is not sent again.
    assert.equal(heads().length, 1);
  });

test('A request its person merges on the host is noticed, and what follows it starts', async (t) => {
  const f = start(t, 'apart');
  const main = f.remote();
  forge(f, 'github');
  f.rule();
  f.env.RELAIS_TEST_LOOK_MS = '500';
  const check = ['--check', 'node --check answer.cjs'];
  const auto = ['--auto-start', '--day-budget', '50'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', ...check, ...auto);
  const note = (n, ...args) =>
    f.cli('ticket', 'Note ' + n, '--criteria', 'Say OK', '--scope', `note${n}.txt`, ...args).id;
  const first = note(1);
  const next = note(2, '--depends', first);
  f.cli('launch', first, next);
  f.service();
  await until(() => f.get(first).link, 'the request');
  assert.equal(f.get(next).state, 'open');
  accepts(f);
  await until(() => f.get(first).state === 'delivered', 'the merge seen by the service');
  await until(() => f.get(next).link, 'the request of the next one', 40000);
  f.git('fetch', '-q', 'origin');
  assert.equal(f.git('show', main() + ':note1.txt'), 'OK');
});

test('Requests that this machine cannot look at stop nothing else, and each one is named', async (t) => {
  const f = start(t, 'apart');
  f.remote();
  forge(f, 'github');
  f.rule();
  f.env.RELAIS_TEST_LOOK_MS = '500';
  const check = ['--check', 'node --check answer.cjs'];
  const auto = ['--auto-start', '--day-budget', '50'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', ...check, ...auto);
  const note = (n) => {
    const what = ['--criteria', 'Say OK', '--scope', `note${n}.txt`];
    return f.cli('launch', f.cli('ticket', 'Note ' + n, ...what).id).id;
  };
  const ids = [1, 2].map(note);
  const run = f.service();
  const wait = (check, what) => until(check, () => what + ' · ' + run.log(), 40000);
  await wait(() => ids.every((id) => f.get(id).link), 'both requests');
  const file = (id, name) => join(marker(f, id), '..', name);
  const said = (id) => run.log().split(`${id} · Permission denied`).length - 1;
  for (const id of ids) chmodSync(file(id, 'launcher.log'), 0o400);
  await wait(() => ids.every(said), 'what stops each look');
  const next = note(3);
  await wait(() => f.get(next).link, 'the request of another ticket');
  assert.deepEqual(ids.map(said), [1, 1], run.log());
  // Looked at again, then stopped once more, it is named once more.
  const looked = () => {
    const look = file(ids[0], 'look');
    return existsSync(look) && /"pid"/.test(readFileSync(look, 'utf8'));
  };
  chmodSync(file(ids[0], 'launcher.log'), 0o600);
  await wait(looked, 'a look at the first one');
  chmodSync(file(ids[0], 'launcher.log'), 0o400);
  await wait(() => said(ids[0]) === 2, 'what stops it again');
  assert.equal(said(ids[1]), 1, run.log());
});

test('A merge the host refuses is shown at once, and is not tried again alone', async (t) => {
  const f = start(t);
  const main = f.remote();
  forge(f, 'github', { RELAIS_FORGE_REFUSE: 'Review required by branch protection' });
  f.rule();
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash');
  const before = main();
  const { id } = f.draft();
  assert.match(f.run('go', id).stderr, /Review required by branch protection/);
  const { state, point } = f.get(id);
  assert.deepEqual([state, point.kind, point.until], ['approval', 'forge', undefined]);
  assert.match(point.text, /Review required by branch protection/);
  assert.equal(f.cli('inbox').total, 1);
  assert.match(f.run('show', id).stdout, /Review required by branch protection/);
  const run = f.service();
  await until(() => /Service ready/.test(run.log()), 'the service');
  await pause(1500);
  assert.doesNotMatch(run.log(), /Merging/);
  assert.equal(main(), before);
  // A person has settled it on the host.
  delete f.env.RELAIS_FORGE_REFUSE;
  assert.equal(f.cli('sync', id).state, 'delivered');
});

test('A deployment that fails after a merged request runs once, then waits for a person', async (t) => {
  const f = start(t);
  f.remote();
  forge(f, 'github', { RELAIS_FORGE_PENDING: '100000' });
  const tries = join(f.tmp, 'tries'),
    ready = join(f.tmp, 'ready');
  f.rule();
  const deploy = `echo try >> '${tries}'; test -f '${ready}' || { echo 'No space left'; exit 1; }`;
  const ship = ['--merge', 'squash', '--deploy', deploy, '--accept'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', ...ship);
  const { id } = f.draft('--start', '--background');
  await until(() => f.get(id).link, 'a published request');
  f.run('stop', id);
  await until(
    () => !existsSync(join(f.dir, 'profiles', 'local', 'jobs', id, 'running.json')),
    'the end of the watch',
  );
  const file = f.env.RELAIS_FORGE_FILE;
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), pending: 0 }));
  f.service();
  await until(() => /No space left/.test(f.get(id).point?.text), 'the reason of the failure');
  await pause(1500);
  assert.equal(readFileSync(tries, 'utf8'), 'try\n');
  assert.equal(f.cli('inbox').total, 1);
  writeFileSync(ready, '');
  // What the project checks since then says nothing of what it has merged.
  f.cli('init', '--project', 'demo', '--check', 'false');
  assert.equal(f.cli('sync', id).state, 'delivered');
  assert.equal(readFileSync(tries, 'utf8'), 'try\ntry\n');
});

test('A request its device watches asks nothing of anyone', async (t) => {
  const f = start(t);
  f.remote();
  const request = forge(f, 'github', { RELAIS_FORGE_PENDING: '100000' });
  f.rule();
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash');
  const ticket = f.draft('--start', '--background');
  await until(() => f.get(ticket.id).link, 'a published request');
  const { point } = f.get(ticket.id);
  assert.equal(point.kind, 'forge');
  assert.ok(point.until > Date.now());
  assert.equal(f.cli('inbox').total, 0);
  assert.match(f.run('show', ticket.id).stdout, /Relais merges once the checks/);
  f.run('stop', ticket.id);
  await until(
    () => !existsSync(join(f.dir, 'profiles', 'local', 'jobs', ticket.id, 'running.json')),
    'the end of the watch',
  );
  // The machine restarts: the service takes the request up where it was.
  writeFileSync(join(f.tmp, 'request.json'), JSON.stringify({ ...request(), pending: 2 }));
  const run = f.service();
  await until(() => f.get(ticket.id).state === 'delivered', 'the merge after a restart');
  assert.match(run.log(), /Merging R-/);
});

test('However many requests a device watches, none of them takes a place', async (t) => {
  const f = start(t, 'apart');
  f.remote();
  const request = forge(f, 'github', { RELAIS_FORGE_PENDING: '100000', RELAIS_TEST_FORGE_MS: '500' });
  f.rule();
  f.cli('tune', '--max-runs', '1');
  const check = ['--check', 'node --check answer.cjs'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash', ...check);
  const watched = (id) => waits(f, id);
  const stop = async (id) => {
    f.run('stop', id);
    await until(() => !existsSync(marker(f, id)), 'the end of the watch');
  };
  const ids = [];
  for (const n of [1, 2, 3, 4]) {
    const wants = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`];
    const { id } = f.cli('ticket', 'Note ' + n, ...wants, '--start', '--background');
    await until(
      () => watched(id),
      () => `the watch of request ${n} · ${f.get(id).point?.text}`,
    );
    ids.push(id);
  }
  assert.ok(ids.every(watched));
  // The machine restarts: the service takes the requests up where they were. It
  // begins with a few of them, and with the others once their host answers.
  for (const id of ids) await stop(id);
  const begun = () => ids.filter((id) => f.launches(id, 'merge-').length).length;
  request.host('slow');
  const run = f.service();
  await until(
    () => begun() === 3,
    () => 'the first ones · ' + run.log(),
  );
  await pause(1000);
  assert.equal(begun(), 3);
  request.host();
  await until(
    () => ids.every(watched),
    () => 'the watch of each · ' + run.log(),
  );
  run.child.kill();
  for (const id of ids) await stop(id);
});

test('A request that is only watched keeps nothing of the day from the next ticket', async (t) => {
  const f = start(t, 'apart');
  f.remote();
  forge(f, 'github', { RELAIS_FORGE_PENDING: '100000' });
  f.rule();
  const check = ['--check', 'node --check answer.cjs'];
  const auto = ['--auto-start', '--day-budget', '4.5', '--budget', '4', '--accept'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', '--merge', 'squash', ...check, ...auto);
  const [first, next] = [1, 2].map((n) => {
    const wants = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`];
    return f.cli('ticket', 'Note ' + n, ...wants).id;
  });
  f.cli('launch', first, next);
  const before = f.service();
  await until(() => f.get(first).link, 'a published request');
  // The machine restarts: its agent has ended, and what it left to spend with it.
  before.child.kill();
  await once(before.child, 'exit');
  f.run('stop', first);
  await until(() => !existsSync(marker(f, first)), 'the end of the watch');
  assert.equal(f.get(next).state, 'open');
  const run = f.service();
  await until(
    () => f.get(next).link,
    () => 'the next ticket · ' + run.log(),
  );
});

test('A service that starts asks about a few requests at a time', async (t) => {
  const f = start(t, 'apart');
  f.remote();
  const request = forge(f, 'github');
  f.rule();
  const check = ['--check', 'node --check answer.cjs'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', ...check);
  // Each of them waits for the person who merges it.
  const ids = [1, 2, 3, 4, 5].map((n) => {
    const wants = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`];
    return f.cli('ticket', 'Note ' + n, ...wants, '--start').id;
  });
  const asked = () => ids.filter((id) => f.launches(id, 'look').length).length;
  request.host('slow');
  const run = f.service();
  await until(
    () => asked() === 3,
    () => 'the first ones · ' + run.log(),
  );
  await pause(1000);
  assert.equal(asked(), 3);
  request.host();
  await until(
    () => asked() === 5,
    () => 'the others · ' + run.log(),
  );
});

// A command that asks for another time the first times, then does its work.
const unready = (tmp, name, times, then = ':') => {
  const file = join(tmp, name);
  const away = `{ echo the ${name} is away; exit 75; }`;
  return `echo x >> '${file}'; [ $(wc -l < '${file}') -gt ${times} ] || ${away}; ${then}`;
};
const plays = (f, name) => readFileSync(join(f.tmp, name), 'utf8').split('\n').length - 1;
const incidents = (f, id) => f.said(id).filter((e) => /^(incident|note) · .*exit 75/s.test(e));

test('A merge and a deployment that ask for another time are tried again later', (t) => {
  const f = start(t);
  const main = f.remote();
  f.rule();
  f.env.RELAIS_TEST_RETRY_MS = '10';
  const push = 'git push -q origin "$RELAIS_COMMIT:refs/heads/$RELAIS_BASE"';
  const merge = ['--merge', 'push', '--merge-command', unready(f.tmp, 'host', 2, push)];
  const deploy = ['--deploy', unready(f.tmp, 'cluster', 2)];
  f.cli('init', '--project', 'demo', ...merge, ...deploy, '--accept');
  const { id } = f.draft();
  const { status, stderr } = f.run('go', id);
  assert.equal(status, 0, stderr);
  assert.match(stderr, /merge could not answer \(exit 75\)\. Last line · the host is away/);
  assert.match(stderr, /deploy could not answer \(exit 75\)\. Last line · the cluster is away/);
  const { state, evidence, milestones } = f.get(id);
  assert.deepEqual([state, main()], ['delivered', evidence.sha]);
  assert.deepEqual(
    milestones.map((m) => m.stage),
    ['merged', 'deployed'],
  );
  assert.deepEqual([plays(f, 'host'), plays(f, 'cluster'), incidents(f, id)], [3, 3, []]);
});

test('A delivery by hand that finds no answer says how to go on with it', (t) => {
  const f = start(t);
  const main = f.remote();
  const host = join(f.tmp, 'host');
  const push = 'git push -q origin "$RELAIS_COMMIT:refs/heads/$RELAIS_BASE"';
  const merge = ['--merge', 'push', '--merge-command', `[ -e '${host}' ] || exit 75; ${push}`];
  f.cli('init', '--project', 'demo', ...merge, '--accept');
  const { id } = f.draft();
  const { worktree } = f.cli('go', id, '--manual');
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  const { evidence } = f.cli('finish', id, 'The answer is 42');
  f.cli('approve', id, '--commit', evidence.sha);
  const { status, stderr } = f.run('land', id);
  assert.equal(status, 1);
  const [, words] = / · claude-relais (.*)$/m.exec(stderr);
  writeFileSync(host, '');
  f.cli(...words.split(' '));
  assert.deepEqual([f.get(id).state, main()], ['delivered', evidence.sha]);
});

test('So are the merge of a request and the deployment after it', async (t) => {
  const own = (tmp) => ['--merge-command', unready(tmp, 'host', 2, SQUASH)];
  const wait = (tmp) => unready(tmp, 'cluster', 2);
  const vars = { RELAIS_TEST_RETRY_MS: '10' };
  const { f, id, request, proof } = await watched(t, { wait, own, vars });
  request.host('green');
  await until(
    () => f.get(id).state === 'delivered',
    () => 'the end of it · ' + JSON.stringify(f.get(id).point),
  );
  assert.ok(existsSync(proof));
  assert.deepEqual([plays(f, 'host'), plays(f, 'cluster'), incidents(f, id)], [3, 3, []]);
});

// What the first ticket brings is checked with a phone, which is not there yet.
// This machine runs one agent at a time, and its project more tickets.
const phoneless = (t) => {
  const f = start(t, 'apart');
  const names = ['agent', 'phone', 'broken', 'played'];
  const [gate, phone, broken, played] = names.map((name) => join(f.tmp, name));
  Object.assign(f.env, { FAKE_CLAUDE_GATE: gate, RELAIS_TEST_RETRY_MS: '300' });
  f.rule();
  f.cli('tune', '--max-runs', '1');
  f.cli('admin', 'update-project', 'demo', '--parallel', '3');
  const check = [
    `[ -e note1.txt ] || exit 0; echo x >> '${played}'`,
    `[ ! -e '${broken}' ] || { echo it does not ring; exit 1; }`,
    `[ -e '${phone}' ] || { echo no phone; exit 75; }`,
  ].join('; ');
  const own = ['--check', check, '--auto-start', '--day-budget', '50', '--trusted', '--accept'];
  f.cli('init', '--project', 'demo', ...own);
  f.note = (n) => {
    const spec = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`];
    return f.cli('launch', f.cli('ticket', 'Note ' + n, ...spec).id).id;
  };
  // The agent of a note ends once it is let go.
  f.holds = (n) => writeFileSync(`${gate}.worker.note${n}`, '');
  f.held = (n) => existsSync(`${gate}.worker.note${n}.open`);
  f.opens = (run, n) =>
    until(
      () => f.held(n),
      () => `the agent of note ${n} · ` + run.log() + f.plan(),
    );
  f.lets = (n) => rmSync(`${gate}.worker.note${n}`);
  f.plugs = () => writeFileSync(phone, '');
  f.plan = () => f.run('status', '--plan').stdout;
  f.waits = (run) =>
    until(
      () => /check gave no answer · tried again at \d/.test(f.plan()),
      () => 'the wait of its check · ' + run.log() + f.plan(),
    );
  // A person stops it there.
  f.stops = async (id) => {
    f.cli('stop', id);
    await until(() => !existsSync(marker(f, id)), 'the end of its job');
  };
  // They ask for its checks again, and the service plays them until it has an answer.
  f.replays = async (run, id) => {
    await f.stops(id);
    assert.equal(f.run('recheck', id).status, 1);
    await f.waits(run);
  };
  // The machine stops, with all that runs on it.
  f.cuts = async (run, id) => {
    const { pid } = JSON.parse(readFileSync(marker(f, id), 'utf8'));
    for (const one of [run.child.pid, pid]) process.kill(one, 'SIGKILL');
    await until(() => over(pid), 'the end of the job');
  };
  // What they ask for finds no place, and the service promises to do it.
  f.asks = (...args) => {
    const { status, stdout, stderr } = f.run(...args);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^This (project|machine) already runs as many /);
    assert.match(stdout, /\. The service goes on with it at the next place, before any new ticket\./);
  };
  f.ends = (run, ...ids) =>
    until(
      () => ids.every((id) => f.get(id).state === 'delivered'),
      () => 'the end of them · ' + run.log() + f.plan(),
    );
  return f;
};

test('A ticket whose check waits for an answer leaves its place to the next one, and says so', async (t) => {
  const f = phoneless(t);
  f.holds(2);
  const first = f.note(1);
  const run = f.service();
  const waits = /check gave no answer · tried again at \d.* · \/.*-check\.log/;
  await until(
    () => waits.test(f.run('show', first).stdout),
    () => 'the wait of its check · ' + run.log() + f.plan(),
  );
  const next = f.note(2);
  await f.opens(run, 2);
  f.plugs();
  // The next one has the only place by then.
  await until(
    () => /check gave no answer · tried again as soon as there is a place/.test(f.plan()),
    () => 'its wait for a place · ' + run.log() + f.plan(),
  );
  assert.equal(f.get(first).state, 'working');
  f.lets(2);
  await f.ends(run, first, next);
  assert.deepEqual([f.roles(first), incidents(f, first)], [['worker'], []]);
});

test('A check that waited for an answer when its machine stopped is played again after that', async (t) => {
  const f = phoneless(t);
  const first = f.note(1);
  let run = f.service();
  await f.waits(run);
  await f.cuts(run, first);
  f.plugs();
  run = f.service();
  await f.ends(run, first);
  assert.deepEqual(f.roles(first), ['worker']);
});

for (const left of ['the mark of its job', 'nothing'])
  test(`So are those asked for again by a person, without a session · left with ${left}`, async (t) => {
    const f = phoneless(t);
    const first = f.note(1);
    let run = f.service();
    await f.waits(run);
    await f.replays(run, first);
    await f.cuts(run, first);
    if (left === 'nothing') {
      rmSync(marker(f, first));
      f.plugs();
      run = f.service();
      await f.ends(run, first);
    } else {
      // What they find is for whoever asked.
      writeFileSync(join(f.tmp, 'broken'), '');
      run = f.service();
      await until(
        () => f.get(first).point?.kind === 'return',
        () => 'their failure · ' + run.log() + f.plan(),
      );
      await pause(1000);
      assert.equal(f.get(first).state, 'paused');
    }
    assert.deepEqual(f.roles(first), ['worker']);
  });

test('What a person asks for again without an answer is played later by the service', async (t) => {
  const f = phoneless(t);
  const first = f.note(1);
  const run = f.service();
  await f.waits(run);
  await f.stops(first);
  const { status, stderr } = f.run('recheck', first);
  assert.equal(status, 1);
  assert.match(stderr, /check could not answer \(exit 75\)\. .* · claude-relais recheck R-/);
  f.plugs();
  await f.ends(run, first);
  assert.deepEqual(f.roles(first), ['worker']);
});

// Until when nobody starts a session here.
const later = () => Date.now() + 3600_000;
for (const [why, file, held] of [
  ['the quota is used up', 'outage.json', () => ({ '': { until: later() } })],
  [
    'Claude Code asks something',
    join('halted', 'openings', 'demo.json'),
    () => ({ project: 'demo', why: 'Claude Code asks', tries: 1, said: Date.now(), at: later() }),
  ],
])
  test(`These checks open no session, and do not wait either while ${why}`, async (t) => {
    const f = phoneless(t);
    const first = f.note(1);
    const run = f.service();
    await f.waits(run);
    await f.stops(first);
    const path = join(f.dir, 'profiles', 'local', file);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, JSON.stringify(held()));
    const next = f.note(2);
    assert.equal(f.run('recheck', first).status, 1);
    f.plugs();
    await f.ends(run, first);
    await pause(500);
    assert.deepEqual([f.roles(first), f.get(next).state], [['worker'], 'open']);
  });

test('What Relais itself writes on a ticket is no word for a session', async (t) => {
  const f = phoneless(t);
  const first = f.note(1);
  let run = f.service();
  await f.waits(run);
  await f.cuts(run, first);
  const budget = (usd) => f.cli('init', '--project', 'demo', '--budget', usd);
  budget('0.01');
  run = f.service();
  await until(
    () => f.get(first).state === 'paused',
    () => 'the end of its job · ' + run.log() + f.plan(),
  );
  f.cli('launch', first);
  await until(
    () => f.said(first).some((said) => /^note · Cannot go on as asked/.test(said)),
    () => 'the reason · ' + run.log() + f.said(first).join('\n'),
  );
  f.plugs();
  budget('5');
  f.cli('launch', first);
  await f.ends(run, first);
  assert.deepEqual(f.roles(first), ['worker']);
});

// When something first happened to a ticket.
const began = (f, id, action) => f.cli('show', id).events.findLast((e) => e.action === action).at;

test('A new ticket does not take the place that a check waits for', async (t) => {
  const f = phoneless(t);
  f.holds(2);
  const early = f.note(1);
  const run = f.service();
  await f.waits(run);
  const [next, last] = [2, 3].map(f.note);
  await f.opens(run, 2);
  f.plugs();
  await until(
    () => /tried again as soon as there is a place/.test(f.plan()),
    () => 'its wait for a place · ' + run.log() + f.plan(),
  );
  await pause(500);
  f.lets(2);
  await f.ends(run, early, next, last);
  assert.ok(began(f, early, 'submit') <= began(f, last, 'claim'), f.said(early).join('\n'));
});

test('A check asked for again in a project that is full is played before any new ticket', async (t) => {
  const f = phoneless(t);
  f.cli('admin', 'update-project', 'demo', '--parallel', '1');
  f.holds(2);
  const [early, next, last] = [1, 2, 3].map(f.note);
  const run = f.service();
  await f.waits(run);
  f.cli('stop', early);
  await f.opens(run, 2);
  f.plugs();
  f.asks('recheck', early);
  f.lets(2);
  await f.ends(run, early, next, last);
  assert.deepEqual(f.roles(early), ['worker']);
  assert.ok(began(f, early, 'submit') <= began(f, last, 'claim'), f.said(early).join('\n'));
});

test('Checks that had passed are all played again in their turn, whatever is left to spend', async (t) => {
  const f = phoneless(t);
  f.plugs();
  f.cli('admin', 'update-project', 'demo', '--parallel', '1', '--approval', 'person');
  f.holds(2);
  const first = f.note(1);
  f.note(2);
  const run = f.service();
  await f.opens(run, 2);
  assert.deepEqual([f.get(first).state, plays(f, 'played')], ['approval', 1]);
  f.cli('init', '--project', 'demo', '--budget', '0.01');
  for (let n = 0; n < 5; n++) f.asks('recheck', first);
  f.lets(2);
  await until(
    () => plays(f, 'played') === 2 && f.get(first).state === 'approval',
    () => 'its checks · ' + run.log() + f.plan(),
  );
  assert.deepEqual(f.roles(first), ['worker']);
});

test('Checks that the service plays for a person open no session when they fail', async (t) => {
  const f = phoneless(t);
  const first = f.note(1);
  const run = f.service();
  await f.waits(run);
  await f.stops(first);
  assert.equal(f.run('recheck', first).status, 1);
  writeFileSync(join(f.tmp, 'broken'), '');
  const fails = () => f.get(first).point?.kind === 'return';
  await until(fails, () => 'their failure · ' + run.log() + f.plan());
  await pause(1000);
  assert.deepEqual([f.get(first).state, f.roles(first)], ['paused', ['worker']]);
  // Repaired, and asked for again in a project that is full.
  f.cli('admin', 'update-project', 'demo', '--parallel', '1');
  f.holds(2);
  const next = f.note(2);
  await f.opens(run, 2);
  f.plugs();
  rmSync(join(f.tmp, 'broken'));
  f.asks('recheck', first);
  f.lets(2);
  await f.ends(run, first, next);
  assert.deepEqual(f.roles(first), ['worker']);
});

for (const when of ['before their turn', 'while they wait for an answer'])
  test(`A note that comes ${when} is read by a session before the delivery`, async (t) => {
    const f = phoneless(t);
    const first = f.note(1);
    const run = f.service();
    await f.waits(run);
    await f.stops(first);
    const full = when === 'before their turn';
    if (full) {
      f.cli('admin', 'update-project', 'demo', '--parallel', '1');
      f.holds(2);
      f.note(2);
      await f.opens(run, 2);
      f.asks('recheck', first);
    } else {
      assert.equal(f.run('recheck', first).status, 1);
      await f.waits(run);
    }
    f.cli('note', first, 'Say it in English');
    f.plugs();
    if (full) f.lets(2);
    await f.ends(run, first);
    assert.deepEqual(f.roles(first), ['worker', 'worker']);
  });

test('So is one that comes before the machine stops in the middle of them', async (t) => {
  const f = phoneless(t);
  const first = f.note(1);
  let run = f.service();
  await f.waits(run);
  await f.replays(run, first);
  f.cli('note', first, 'Say it in English');
  await f.cuts(run, first);
  f.plugs();
  run = f.service();
  await f.ends(run, first);
  assert.deepEqual(f.roles(first), ['worker', 'worker']);
});

test('So is one that comes as the service is about to play them', async (t) => {
  const f = phoneless(t);
  const first = f.note(1);
  const run = f.service();
  await f.waits(run);
  await f.stops(first);
  run.child.kill();
  await once(run.child, 'exit');
  const { rev } = f.get(first);
  f.cli('note', first, 'Say it in English');
  f.plugs();
  // It had chosen them before that.
  f.env.RELAIS_MANAGED = '1';
  const { status, stderr } = f.run('recheck', first, '--expected-rev', String(rev));
  delete f.env.RELAIS_MANAGED;
  assert.deepEqual([status, f.get(first).state], [1, 'paused'], stderr);
  await f.ends(f.service(), first);
  assert.deepEqual(f.roles(first), ['worker', 'worker']);
});

test('So is one that comes while the service waits to deliver', async (t) => {
  const f = chaining(t, PASSES);
  f.env.RELAIS_TEST_RETRY_MS = '300';
  const phone = join(f.tmp, 'phone');
  const full = `echo x >> '${join(f.tmp, 'full')}'; [ -e '${phone}' ] || exit 75`;
  f.cli('init', '--project', 'demo', '--regression', full, '--accept');
  const goes = f.holds(2);
  const [first, last] = [1, 2].map((n) => f.note(n));
  const run = f.service();
  await run.rests(first);
  // Without the one that was to take it along, it goes by itself: what is left of
  // it opens no session.
  f.cli('stop', last);
  goes();
  await until(() => f.fulls() > 0, run.how('its full check'), 40000);
  f.cli('note', first, 'Write note1.txt again, better.');
  writeFileSync(phone, '');
  await run.ends(first);
  assert.deepEqual(f.roles(first), ['worker', 'worker']);
  assert.equal(f.git('show', f.main() + ':note1.txt').trim(), 'Better');
});

for (const when of ['before its checks have their turn', 'while they wait for an answer'])
  test(`Work that someone changes ${when} is left to them`, async (t) => {
    const f = phoneless(t);
    const first = f.note(1);
    const run = f.service();
    await f.waits(run);
    await f.stops(first);
    const job = (file) => readFileSync(join(marker(f, first), '..', file), 'utf8');
    const mine = join(JSON.parse(job('work.json')).path, 'note1.txt');
    const full = when.startsWith('before');
    if (full) {
      f.cli('admin', 'update-project', 'demo', '--parallel', '1');
      f.holds(2);
      f.note(2);
      await f.opens(run, 2);
      f.asks('recheck', first);
    } else {
      assert.equal(f.run('recheck', first).status, 1);
      await f.waits(run);
    }
    writeFileSync(mine, 'Mine\n');
    f.plugs();
    if (full) f.lets(2);
    const last = full ? f.note(3) : first;
    const ended = () => ['delivered', 'paused'].includes(f.get(last).state);
    await until(ended, () => 'its end · ' + run.log() + f.plan());
    await pause(1000);
    assert.deepEqual([f.get(first).state, f.roles(first)], ['paused', ['worker']]);
    assert.equal(readFileSync(mine, 'utf8'), 'Mine\n');
    // Nor is anything asked for that can only be refused.
    assert.doesNotMatch(job('launcher.log'), /Recheck requires/);
  });

test('Work done by hand is freed if its delivery dies while a check has no answer', async (t) => {
  const f = phoneless(t);
  f.remote();
  f.cli('init', '--project', 'demo', '--merge', 'push', '--accept');
  f.cli('admin', 'update-project', 'demo', '--approval', 'person');
  f.plugs();
  const { id } = f.cli('ticket', 'Note 1', '--criteria', 'Write note1.txt');
  const { worktree } = f.cli('go', id, '--manual');
  writeFileSync(join(worktree, 'note1.txt'), 'OK\n');
  const { evidence } = f.cli('finish', id, 'Write the note');
  // What landed since has its checks played again.
  execFileSync('/bin/sh', ['-c', f.colleague('other.txt', 'Theirs')]);
  rmSync(join(f.tmp, 'phone'));
  f.cli('approve', id, '--commit', evidence.sha);
  let run = f.service();
  await until(
    () => /check gave no answer · tried again at \d/.test(f.run('show', id).stdout),
    () => 'the wait of its check · ' + run.log(),
  );
  assert.equal(f.get(id).state, 'working');
  await f.cuts(run, id);
  run = f.service();
  await until(
    () => f.get(id).state === 'paused',
    () => 'the ticket freed · ' + run.log(),
  );
});

for (const how of ['someone stops it', 'the machine stops'])
  test(`What a check has left when ${how} in the middle of it is no part of the work`, async (t) => {
    const f = phoneless(t);
    const [begun, goes] = ['begun', 'goes'].map((name) => join(f.tmp, name));
    // It takes away what it writes, once it ends.
    const check = `echo x > left.txt; : > '${begun}'; while [ ! -e '${goes}' ]; do sleep 0.05; done`;
    f.cli('init', '--project', 'demo', '--check', check + '; rm -f left.txt', '--accept');
    const id = f.note(1);
    let run = f.service();
    await until(
      () => existsSync(begun),
      () => 'its check · ' + run.log() + f.plan(),
    );
    if (how.startsWith('someone')) {
      await f.stops(id);
      writeFileSync(goes, '');
      f.cli('recheck', id);
    } else {
      await f.cuts(run, id);
      writeFileSync(goes, '');
      run = f.service();
    }
    await f.ends(run, id);
    const files = f.git('ls-tree', '--name-only', f.get(id).evidence.sha).split('\n');
    assert.deepEqual([files.includes('note1.txt'), files.includes('left.txt')], [true, false]);
    assert.deepEqual(f.roles(id), ['worker']);
  });

test('A review asked for on a machine that is full begins before any new ticket', async (t) => {
  const f = phoneless(t);
  f.plugs();
  f.cli('init', '--project', 'demo', '--review', 'always');
  const gate = f.env.FAKE_CLAUDE_GATE + '.review.note1';
  writeFileSync(gate, '');
  f.holds(2);
  const [early, next, last] = [1, 2, 3].map(f.note);
  const run = f.service();
  await until(
    () => existsSync(gate + '.open'),
    () => 'the first review · ' + run.log() + f.plan(),
  );
  f.cli('stop', early);
  rmSync(gate);
  await f.opens(run, 2);
  const again = f.run('recheck', early);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /Its review begins in its turn: claude-relais status --plan/);
  f.asks('review', early);
  assert.equal(f.get(early).state, 'review');
  // Nobody else would read it before the delivery.
  f.cli('note', early, 'Say it in English');
  const reads = f.env.FAKE_CLAUDE_GATE + '.worker';
  writeFileSync(reads, '');
  f.lets(2);
  await until(
    () => existsSync(reads + '.open'),
    () => 'the session that reads it · ' + run.log() + f.plan(),
  );
  // An agent has it in hand again.
  assert.deepEqual([f.get(early).state, f.get(early).claim.managed], ['working', true]);
  rmSync(reads);
  await f.ends(run, early, next, last);
  assert.deepEqual(f.roles(early), ['worker', 'review', 'worker', 'review']);
  assert.ok(began(f, early, 'review') <= began(f, last, 'claim'), f.said(early).join('\n'));
});

test('The service reads again what it had started, and leaves to a person what they had', async (t) => {
  const f = start(t, 'apart');
  const own = ['--review', 'never', '--auto-start', '--day-budget', '50'];
  f.cli('init', '--project', 'demo', '--check', 'true', ...own);
  f.cli('admin', 'update-project', 'demo', '--parallel', '2');
  const note = (n) => {
    const spec = ['--criteria', `Write note${n}.txt`, '--scope', `note${n}.txt`];
    return f.cli('ticket', 'Note ' + n, ...spec).id;
  };
  const [theirs, ours] = [note(1), note(2)];
  f.cli('go', theirs);
  f.cli('launch', ours);
  const run = f.service();
  const plan = () => f.run('status', '--plan').stdout;
  const waits = (id, sessions) =>
    until(
      () => f.get(id).state === 'approval' && f.roles(id).length === sessions,
      () => 'the approval of ' + id + ' · ' + run.log() + plan(),
    );
  await waits(ours, 1);
  f.cli('init', '--project', 'demo', '--review', 'always');
  for (const id of [theirs, ours]) f.cli('recheck', id);
  await waits(ours, 2);
  await pause(1000);
  assert.deepEqual([f.get(theirs).state, f.roles(theirs).length], ['review', 1]);
  assert.match(plan(), new RegExp(`${theirs} · Waits · to read: claude-relais review ${theirs} ·`));
});

for (const how of ['a command', 'the page'])
  test(`A ticket whose check waits for an answer can be stopped · by ${how}`, async (t) => {
    const f = phoneless(t);
    const first = f.note(1);
    await f.waits(f.service());
    if (how === 'a command') f.cli('stop', first);
    else {
      // It only changes the ticket.
      const db = new DatabaseSync(join(f.dir, 'profiles', 'local', 'store.sqlite'));
      db.exec('PRAGMA busy_timeout=5000');
      const point = JSON.stringify({ kind: 'pause', text: 'Paused by the holder' });
      const stop = "data=json_set(data,'$.state','paused','$.point',json(?))";
      const text = `UPDATE tickets SET rev=rev+1,${stop} WHERE id=?`;
      assert.equal(db.prepare(text).run(point, first).changes, 1);
      db.close();
    }
    await until(() => !existsSync(marker(f, first)), 'the end of its job');
    f.plugs();
    await pause(1500);
    const { state, point } = f.get(first);
    assert.deepEqual([state, point.kind], ['paused', 'pause']);
  });

test('Once its command leads to another build, the service gives way to it', async (t) => {
  const f = start(t);
  const link = join(f.tmp, 'claude-relais');
  const install = (name) => {
    copyFileSync(bin, join(f.tmp, name));
    symlinkSync(join(f.tmp, name), link + '.new');
    renameSync(link + '.new', link);
  };
  install('one');
  const run = f.service(link);
  await until(() => /Service ready/.test(run.log()), 'the service');
  f.draft('--topic', 'Before');
  await pause(1000);
  assert.equal(run.child.exitCode, null);
  install('two');
  f.draft('--topic', 'After');
  await until(() => run.child.exitCode !== null, 'its end');
  assert.equal(run.child.exitCode, 0);
});

test('The service is installed as a systemd unit of the person, and removed', (t) => {
  const f = start(t);
  const programs = join(f.tmp, 'programs'),
    calls = join(f.tmp, 'calls');
  mkdirSync(programs);
  writeFileSync(join(programs, 'systemctl'), `#!/bin/sh\necho "$*" >> '${calls}'\n`, { mode: 0o700 });
  Object.assign(f.env, {
    PATH: programs + ':' + f.env.PATH,
    XDG_CONFIG_HOME: join(f.tmp, 'config %h "quoted"'),
  });
  const unit = join(f.env.XDG_CONFIG_HOME, 'systemd/user/claude-relais.service');
  assert.deepEqual(f.cli('service', 'status').installed, false);
  const state = f.cli('service', 'install');
  assert.deepEqual([state.installed, state.active, state.projects], [true, true, []]);
  assert.match(state.hints[0], /--auto-start --day-budget/);
  const text = readFileSync(unit, 'utf8');
  assert.match(text, /^ExecStart="\/.*claude-relais" service run$/m);
  assert.ok(text.includes(`Environment="RELAIS_HOME=${f.dir}"`));
  // A run started by the service outlives it.
  assert.match(text, /^KillMode=process$/m);
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '5');
  assert.deepEqual(f.cli('service', 'status').projects, ['demo']);
  assert.match(
    f.run('service', 'status').stdout,
    /^demo · each day here, at most 5 USD · at once, for everyone: 1 · approved by a person · kept on a branch of this machine$/m,
  );
  f.cli('service', 'remove');
  assert.ok(!existsSync(unit));
  assert.match(readFileSync(calls, 'utf8'), /^--user disable --now claude-relais\.service$/m);
});
