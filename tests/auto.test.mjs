// Work that goes on with no person at the keyboard: the project's own rule
// approves, the service starts what was asked for, and an approved delivery
// is merged then deployed. Everything here is off by default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { bin, fixture, until } from './fixtures/native.mjs';
import { waitForEdit } from './fixtures/worktree.mjs';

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
  f.service = () => {
    const child = spawn(bin, ['service', 'run'], { cwd: f.cwd, env: f.env });
    services.push(child);
    let log = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (log += d));
    return { log: () => log };
  };
  f.roles = (id) => f.cli('runs', id).map((r) => r.role);
  f.get = (id) => f.cli('show', id).ticket;
  f.said = (id) => f.cli('show', id).events.map((e) => e.action + ' · ' + e.detail);
  f.rule = () => f.cli('admin', 'update-project', 'demo', '--approval', 'checks');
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
  // Someone else pushes a file to the base, that this checkout never pulls. As a
  // script, it does so once, at the time a check calls it.
  f.colleague = (file, text) => {
    const there = join(f.tmp, 'colleague'),
      script = join(f.tmp, 'push.sh');
    f.git('clone', '-q', join(f.tmp, 'origin.git'), there);
    const lines = [
      'set -e',
      `cd '${there}'`,
      '[ ! -f .git/pushed ] || exit 0',
      `echo '${text}' > ${file}`,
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

test('Two launches that follow each other do not share the same money of the day', async (t) => {
  const f = start(t, 'report');
  f.rule();
  f.cli('admin', 'update-project', 'demo', '--parallel', '2');
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '2', '--budget', '2');
  const ids = ['One', 'Two'].map((topic) => f.draft('--proof', 'report', '--topic', topic).id);
  for (const id of ids) f.cli('launch', id);
  f.service();
  const all = () => ids.every((id) => f.get(id).state === 'delivered');
  await until(all, 'both tickets', 40000);
  // The second one waited for what the first one left.
  const grants = ids.map((id) => f.grants()[id].usd);
  assert.equal(grants.filter((usd) => usd === 2).length, 1, String(grants));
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
  f.cli('init', '--project', 'demo', '--auto-start', '--day-budget', '0.5', '--budget', '2');
  const first = f.draft('--topic', 'One');
  f.cli('launch', first.id);
  const run = f.service();
  // Under a quarter of the usual budget, a ticket would stop halfway.
  await until(() => f.get(first.id).state === 'delivered', 'a first ticket');
  const second = f.draft('--proof', 'report', '--topic', 'Two');
  f.cli('launch', second.id);
  await until(() => /budget of the day/.test(run.log()), 'the limit of the day');
  f.draft('--topic', 'Three');
  await pause(600);
  assert.equal(f.get(second.id).state, 'open');
  assert.equal(run.log().match(/budget of the day/g).length, 1);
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
  const done = f.cli('recheck', ticket.id);
  assert.equal(done.state, 'delivered');
  assert.deepEqual(
    done.milestones.map((m) => m.stage),
    ['merged', 'deployed'],
  );
  assert.equal(f.cli('runs', ticket.id).length, 1);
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
  f.cli('init', '--project', 'demo', '--merge', 'push', '--regression', check, '--trusted', '--accept');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.equal(main(), ticket.evidence.sha);
  assert.equal(f.git('show', main() + ':other.txt'), 'theirs');
  assert.match(f.git('show', main() + ':answer.cjs'), /42/);
  // The branch of this machine has what the remote has, and never went ahead.
  assert.equal(f.git('rev-parse', 'relais/demo/integration'), main());
  assert.deepEqual(f.roles(ticket.id), ['worker']);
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
  return () => JSON.parse(readFileSync(file, 'utf8'));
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

test('A request merged by the command of the project closes the ticket, even if the host does not say so', (t) => {
  const f = start(t);
  const main = f.remote(),
    request = forge(f, 'github');
  const squash =
    'git push -q origin "$(git commit-tree "$RELAIS_COMMIT:" -p "$(git rev-parse "origin/$RELAIS_BASE")" -m Squashed):refs/heads/$RELAIS_BASE"';
  f.rule();
  const ship = ['--merge', 'squash', '--merge-command', squash, '--accept'];
  f.cli('init', '--project', 'demo', '--delivery', 'github', ...ship);
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.equal(request().status, 'active');
  f.git('fetch', '-q', 'origin');
  assert.equal(f.git('log', '-1', '--format=%s', main()), 'Squashed');
  assert.match(f.git('show', 'origin/main:answer.cjs'), /42/);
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
  f.cli('service', 'remove');
  assert.ok(!existsSync(unit));
  assert.match(readFileSync(calls, 'utf8'), /^--user disable --now claude-relais\.service$/m);
});
