import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  symlinkSync,
  readFileSync,
  readdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { resolve, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { waitForEdit } from './fixtures/worktree.mjs';
import { fixture, bin } from './fixtures/native.mjs';
const claude = resolve('tests/fixtures/fake-claude.mjs');
test('Express calls only the patch model and preserves the checkout', (t) => {
  const { git, cli, dir } = fixture(t);
  const initial = git('rev-parse', 'main');
  const ticket = cli('quick', 'Return 42', '--scope', 'answer.cjs');
  assert.equal(ticket.usage.requests, 1);
  assert.equal(ticket.state, 'delivered');
  assert.equal(cli('runs', ticket.id)[0].role, 'patch');
  const metrics = cli('stats')[0];
  assert.equal(metrics.tried, 1);
  assert.equal(metrics.fallback, 0);
  assert.equal(metrics.single, 1);
  assert.equal(git('rev-parse', 'main'), initial);
  assert.equal(git('show', 'relais/demo/integration:answer.cjs'), 'module.exports = 42');
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(existsSync(join(dir, 'profiles/local/store.sqlite')), true);
});
test('The patch model is told what was said on the ticket, or leaves it to a session', (t) => {
  for (const [role, times] of [
    ['patch', 1],
    ['worker', 100],
  ]) {
    const { tmp, cli, env } = fixture(t);
    env.FAKE_CLAUDE_RECORD = join(tmp, 'seen');
    const { id } = cli('quick', 'Return 42', '--scope', 'answer.cjs', '--no-run');
    cli('note', id, 'Use the constant of the config file. '.repeat(times));
    assert.equal(cli('go', id).state, 'delivered');
    assert.deepEqual(
      cli('runs', id).map((r) => r.role),
      [role],
    );
    const { opening } = JSON.parse(readFileSync(join(tmp, `seen.${role}.json`), 'utf8'));
    assert.ok(opening.includes('Use the constant of the config file'), opening);
  }
});
test('A long request takes one patch as long as nothing more was said', (t) => {
  const { cwd, cli, git } = fixture(t);
  const text = 'module.exports = 40\n' + '// Nothing more to say on this value\n'.repeat(180);
  writeFileSync(join(cwd, 'answer.cjs'), text);
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qam', 'Longer');
  const criteria = 'Return 42. ' + 'Keep what is around it. '.repeat(100);
  const { id, state } = cli('quick', 'Return 42', '--criteria', criteria, '--scope', 'answer.cjs');
  assert.equal(state, 'delivered');
  assert.deepEqual(
    cli('runs', id).map((r) => r.role),
    ['patch'],
  );
});
test('An out-of-scope patch hands the same ticket to an implementer', (t) => {
  const { cli } = fixture(t, 'fallback');
  const ticket = cli('quick', 'Return 42', '--scope', 'answer.cjs');
  assert.equal(ticket.state, 'delivered');
  assert.deepEqual(
    cli('runs', ticket.id).map((r) => r.role),
    ['patch', 'worker'],
  );
  assert.equal(cli('status', '--all').total, 1);
  assert.equal(ticket.usage.requests, 2);
  assert.equal(cli('stats')[0].fallback, 1);
  assert.equal(cli('stats')[0].single, 0);
});
test('High risk requires a plan, independent review and approval of the delivered commit', (t) => {
  const { cli, run, draft } = fixture(t);
  cli('tune', '--flow', 'guided');
  const { id } = draft('--high');
  assert.equal(cli('go', id).point.kind, 'plan');
  const ticket = cli('approve', id, '--start');
  assert.equal(ticket.state, 'approval');
  assert.equal(ticket.evidence.review, 'No defects found');
  assert.notEqual(run('approve', id, '--commit', 'a'.repeat(40)).status, 0);
  assert.equal(cli('approve', id, '--commit', ticket.evidence.sha).state, 'landing');
  assert.equal(cli('land', id).state, 'delivered');
  assert.deepEqual(
    cli('runs', id).map((r) => r.role),
    ['plan', 'worker', 'review'],
  );
});
test('The guided path has a change reviewed when the project asks for it too', (t) => {
  for (const asked of [
    ['--review', 'always'],
    ['--review-lines', '100'],
  ]) {
    // 220 lines, all of them where the ticket says.
    const { cli, draft } = fixture(t, 'big');
    cli('init', '--project', 'demo', '--flow', 'guided', ...asked);
    const ticket = draft('--start');
    assert.deepEqual([ticket.state, ticket.evidence.review], ['approval', 'No defects found']);
    assert.deepEqual(
      cli('runs', ticket.id).map((r) => r.role),
      ['worker', 'review'],
    );
  }
});
test('A question frees the project. Choosing by number resumes work.', (t) => {
  const { cli, draft } = fixture(t, 'ask');
  const { id } = draft();
  const question = cli('go', id);
  assert.equal(question.point.kind, 'question');
  assert.equal(cli('inbox').total, 1);
  const answer = cli('answer', id, '1', '--start');
  assert.equal(answer.state, 'delivered');
  assert.equal(answer.lastAnswer, 'Choice forty-two');
});
test('Each of the six options a question may have is chosen by its number', (t) => {
  const { cli, draft } = fixture(t);
  const { id } = draft();
  cli('go', id, '--manual');
  const options = ['CSV', 'JSON', 'XML', 'YAML', 'TOML', 'Parquet'];
  cli('ask', id, 'Which format?', ...options.flatMap((name) => ['--choice', name]));
  assert.equal(cli('answer', id, '6').lastAnswer, 'Parquet');
});
test('An answer written after a sentence is read where it stands', (t) => {
  const { cli, draft } = fixture(t, 'prose');
  cli('tune', '--flow', 'guided');
  const { id } = draft('--high');
  assert.equal(cli('go', id).plan, 'Check the calculation and fix the answer.');
  const ticket = cli('approve', id, '--start');
  assert.equal(ticket.state, 'approval');
  assert.equal(ticket.evidence.review, 'No defects found');
  // No session had to be asked twice.
  assert.deepEqual(
    cli('runs', id).map((r) => r.role),
    ['plan', 'worker', 'review'],
  );
});
test('A session that ends without its answer is asked once, in the same conversation', (t) => {
  const { tmp, cli, draft, env } = fixture(t, 'mute');
  cli('tune', '--flow', 'guided');
  env.FAKE_CLAUDE_RECORD = join(tmp, 'seen');
  const ticket = draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.equal(ticket.evidence.summary, 'Calculation fixed');
  const runs = cli('runs', ticket.id);
  assert.deepEqual(
    runs.map((r) => [r.role, r.resume]),
    [
      ['worker', false],
      ['worker', true],
    ],
  );
  assert.equal(runs[0].session, runs[1].session);
  const seen = JSON.parse(readFileSync(join(tmp, 'seen.worker.json'), 'utf8'));
  assert.ok(seen.args.includes('--resume'));
  assert.match(seen.opening, /^Your last message did not end with the JSON object/);
  assert.ok(seen.opening.length < 300);
});
test('A background task that ends during a turn does not leave the launcher waiting', (t) => {
  const { cli, draft } = fixture(t, 'notice');
  const ticket = draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.equal(ticket.evidence.summary, 'Calculation fixed');
  assert.equal(cli('runs', ticket.id).length, 1);
});
test('A session that waits for its background tests is heard once they end', (t) => {
  const { cli, draft } = fixture(t, 'background');
  const ticket = draft('--start');
  assert.equal(ticket.state, 'delivered');
  // One session, two turns, and no reminder sent in between.
  const runs = cli('runs', ticket.id);
  assert.deepEqual(
    runs.map((r) => [r.role, r.resume, r.usage.requests]),
    [['worker', false, 2]],
  );
});
test('A session that worked after a wait has the whole time for the next one', (t) => {
  const { cli, draft, env } = fixture(t, 'background-twice');
  // Eight times this for each wait: enough for one, not for both.
  env.RELAIS_TEST_WARM_MS = '600';
  const ticket = draft('--start');
  assert.deepEqual([ticket.state, ticket.evidence.summary], ['delivered', 'Calculation fixed']);
  assert.equal(cli('runs', ticket.id).length, 1);
});
test('A server left running ends neither in a lost answer nor in endless turns', (t) => {
  for (const mode of ['server', 'server-chatty', 'server-ask']) {
    const { cli, draft, env } = fixture(t, mode);
    env.RELAIS_TEST_WARM_MS = '150';
    const ticket = draft('--start');
    const [{ usage, waits = 0 }] = cli('runs', ticket.id);
    assert.ok(waits <= 8 && usage.requests <= waits + 1, mode + ' ' + waits);
    if (mode === 'server') {
      // The closing message stands, whatever a later turn says of the wait.
      assert.deepEqual([ticket.state, ticket.evidence.summary], ['delivered', 'Calculation fixed']);
      assert.ok(waits > 0);
    } else if (mode === 'server-chatty') assert.equal(ticket.state, 'delivered');
    // A question needs no end of the server to reach the person.
    else assert.deepEqual([ticket.state, ticket.point.text, waits], ['waiting', 'Which value?', 0]);
  }
});
test('A reviewer about to reach its limit gives its verdict with what it has read', (t) => {
  const { cli, draft } = fixture(t, 'long-review');
  const { id } = draft('--high');
  const ticket = cli('go', id);
  assert.equal(ticket.state, 'approval');
  assert.equal(ticket.evidence.review, 'No defects found');
  assert.equal(cli('runs', id).find((r) => r.role === 'review').usage.requests, 15);
});
test('A review cut short is taken up again on the same commit, and nothing else is redone', (t) => {
  const { cli, run, draft } = fixture(t, 'cut-review');
  const { id } = draft('--high');
  assert.notEqual(run('go', id).status, 0);
  const cut = cli('show', id).ticket;
  assert.deepEqual([cut.state, cut.point.kind, cut.point.step], ['paused', 'machine', 'review']);
  const ticket = cli('go', id);
  assert.equal(ticket.state, 'approval');
  assert.equal(ticket.evidence.review, 'No defects found');
  assert.equal(ticket.evidence.sha, cut.evidence.sha);
  assert.deepEqual(
    cli('runs', id).map((r) => r.role),
    ['worker', 'review', 'review'],
  );
});
test('A review cut short reads the work again on the base that moved, without another session', (t) => {
  const { cli, run, draft, git, cwd } = fixture(t, 'cut-review');
  const { id } = draft('--high');
  assert.notEqual(run('go', id).status, 0);
  const cut = cli('show', id).ticket;
  writeFileSync(join(cwd, 'other.txt'), 'Moved\n');
  git('add', 'other.txt');
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', 'Move the base');
  const ticket = cli('go', id);
  assert.equal(ticket.state, 'approval');
  assert.notEqual(ticket.evidence.sha, cut.evidence.sha);
  assert.equal(git('merge-base', 'main', ticket.evidence.sha), git('rev-parse', 'main'));
  assert.deepEqual(
    cli('runs', id).map((r) => r.role),
    ['worker', 'review', 'review'],
  );
});
test('A plan, a summary and a review that run long are cut with a note, not refused', (t) => {
  const { cli, draft } = fixture(t, 'wordy');
  cli('tune', '--flow', 'guided');
  const { id } = draft('--high');
  const planned = cli('go', id);
  assert.equal(planned.point.kind, 'plan');
  const cut = /One more .+ \[cut by Relais: \d+ characters written, the first ones are kept\]$/;
  assert.match(planned.plan, cut);
  assert.ok(planned.plan.length <= 1600);
  const ticket = cli('approve', id, '--start');
  assert.equal(ticket.state, 'approval');
  assert.match(ticket.evidence.review, cut);
  assert.match(ticket.evidence.summary, cut);
  assert.ok(ticket.evidence.review.length <= 1600 && ticket.evidence.summary.length <= 2000);
});
test('The whole thread goes with the agent, and a resumed one gets the notes added meanwhile', (t) => {
  const { tmp, cli, draft, env } = fixture(t, 'ask');
  env.FAKE_CLAUDE_RECORD = join(tmp, 'seen');
  const seen = () => JSON.parse(readFileSync(join(tmp, 'seen.worker.json'), 'utf8'));
  cli('tune', '--flow', 'guided');
  const { id } = draft();
  const long = 'Keep the old rounding. ' + 'x'.repeat(2400) + ' End of the instruction.';
  cli('note', id, long);
  assert.equal(cli('go', id).point.kind, 'question');
  // The dossier quotes the note short and names the file that holds it whole.
  const first = seen().opening;
  assert.ok(first.includes('Keep the old rounding.') && !first.includes('End of the instruction.'));
  const file = /"thread":"([^"]+thread\.txt)"/.exec(first)[1];
  assert.match(first, /holds every entry in full/);
  const thread = readFileSync(file, 'utf8');
  assert.ok(thread.includes(long));
  assert.match(thread, /#\d+ · \d{4}-\d\d-\d\d \d\d:\d\d UTC · \S+ · note\n/);
  // A note written while the ticket waits reaches the session that resumes.
  cli('note', id, 'Use the constant of the config file');
  assert.equal(cli('answer', id, '1', '--start').state, 'delivered');
  const resumed = seen();
  assert.ok(resumed.args.includes('--resume'));
  assert.ok(resumed.opening.includes('"notes":["Use the constant of the config file"]'));
  assert.ok(!resumed.opening.includes('Keep the old rounding.'));
  assert.match(resumed.opening, /added to the ticket since you last read it/);
});
test('An option written before the command opens no conversation', (t) => {
  const { cli, run } = fixture(t);
  const here = cli('where');
  assert.deepEqual(cli('--profile', 'local', 'where'), here);
  for (const options of [
    ['--json', '--profile=local'],
    ['--profile', 'local', '--json'],
  ])
    assert.deepEqual(JSON.parse(run(...options, 'where').stdout), here);
  assert.match(run('--profile', 'local', 'retire').stderr, /^Relais · /);
});
test('A general pause holds every launch and keeps the answers', (t) => {
  const { cli, run, draft } = fixture(t, 'ask');
  const { id } = draft();
  assert.equal(cli('go', id).point.kind, 'question');
  const other = draft();
  assert.match(run('admin', 'pause').stdout, /Launches are paused/);
  assert.equal(cli('status').paused, true);
  assert.match(run('status').stdout, /Launches are paused/);
  // The answer is recorded, the resumption waits.
  const held = run('answer', id, '1', '--start');
  assert.equal(held.status, 1);
  assert.match(held.stderr, /Launches are paused/);
  assert.deepEqual(
    [cli('show', id).ticket.lastAnswer, cli('show', id).ticket.state],
    ['Choice forty-two', 'paused'],
  );
  assert.match(run('go', other.id).stderr, /Launches are paused/);
  assert.equal(cli('show', other.id).ticket.state, 'open');
  assert.match(run('admin', 'pause', '--off').stdout, /Pause lifted/);
  assert.equal(cli('status').paused, undefined);
  assert.equal(cli('go', id).state, 'delivered');
});
test('Finished work goes on when its cost comes late or never', (t) => {
  // The total written at the end, an estimate from the other requests, nothing.
  for (const [mode, usd, partial] of [
    ['cost-late', 0.05, 0],
    ['cost-stale', 0.04, 1],
    ['cost-missing', 0, 1],
  ]) {
    const { cli, draft } = fixture(t, mode);
    const ticket = cli('go', draft().id);
    assert.equal(ticket.state, 'delivered', mode);
    assert.equal(ticket.calls.worker, 1, mode);
    assert.equal(ticket.usage.usd, usd, mode);
    assert.equal(ticket.calls.partial, partial, mode);
  }
});
test('Finished work goes on when its session is slow to close', async (t) => {
  const { cli, draft, env } = fixture(t, 'stuck');
  const ticket = cli('go', draft().id);
  assert.deepEqual([ticket.state, ticket.calls.worker, ticket.calls.partial], ['delivered', 1, 0]);
  // Nothing of it is left running once the machine answers again.
  const left = () => spawnSync('tmux', ['-L', 'claude-relais', 'ls'], { env }).status === 0;
  for (let i = 0; i < 40 && left(); i++) await pause(250);
  assert.ok(!left());
});
test('A failure preserves an unverified commit. Retirement never restarts it', (t) => {
  const { cli, draft, run, git } = fixture(t, 'halt');
  const { id } = draft();
  assert.notEqual(run('go', id).status, 0);
  const parked = cli('show', id).ticket;
  assert.equal(parked.point.kind, 'machine');
  assert.equal(parked.calls.partial, 1);
  assert.equal(cli('stats')[0].partial, 1);
  assert.equal(git('show', 'relais/demo/' + id + ':answer.cjs'), 'module.exports = 41');
  assert.equal(cli('retire', id).state, 'retired');
  assert.notEqual(run('go', id).status, 0);
});
test(
  'Another terminal can stop and save work without approval during a change',
  { timeout: 30000 },
  async (t) => {
    const { cli, draft, git } = fixture(t, 'wait');
    const { id } = draft();
    const task = cli('go', id, '--background');
    assert.ok(task.pid);
    await waitForEdit(git, id);
    cli('stop', id);
    for (let n = 0; n < 40; n++) {
      if (cli('show', id).ticket.state === 'paused') break;
      await delay(75);
    }
    assert.equal(cli('show', id).ticket.point.kind, 'pause');
    assert.equal(git('show', 'relais/demo/' + id + ':answer.cjs'), 'module.exports = 41');
  },
);
test('A command that only reads does not wait for one that is still saving', (t) => {
  const { cli, run, draft, dir, env } = fixture(t);
  const { id } = draft();
  const store = new DatabaseSync(join(dir, 'profiles/local/store.sqlite'));
  store.exec('BEGIN IMMEDIATE');
  try {
    assert.equal(cli('status', '--all').total, 1);
    for (const words of [['show', id], ['inbox'], ['where'], ['whoami'], ['projects'], ['stats']])
      assert.equal(run(...words, '--json').status, 0, words[0]);
  } finally {
    store.exec('ROLLBACK');
    store.close();
  }
  // A device that takes another name still tells the store.
  assert.equal(cli('whoami').label, 'Office');
  env.RELAIS_DEVICE = 'Laptop';
  assert.equal(cli('whoami').label, 'Laptop');
});
test('Dedicated device settings are local and reversible', (t) => {
  const { run, cli } = fixture(t);
  const lead = () => JSON.parse(run('--name', 'My topic').stdout);
  assert.ok(!lead().args.includes('--dangerously-skip-permissions'));
  cli('setup', '--dedicated', '--accept');
  assert.ok(lead().args.includes('--dangerously-skip-permissions'));
  assert.equal(lead().args.includes('--strict-mcp-config'), true);
  assert.ok(!JSON.parse(run('--full').stdout).args.includes('--strict-mcp-config'));
  cli('setup', '--standard');
  assert.ok(!lead().args.includes('--dangerously-skip-permissions'));
});
test('Atomic bundle creation, one approval and one integration branch change', (t) => {
  const { cwd, git, cli, run } = fixture(t, 'series');
  cli('tune', '--flow', 'guided');
  const spec = {
    topic: 'The answer',
    design: 'Deliver the calculation and its note together',
    tasks: [
      { title: 'Calculation', criteria: 'Return 42', scope: ['answer.cjs'] },
      { title: 'Note', criteria: 'Write 42', scope: ['notes.txt'] },
    ],
  };
  const json = join(cwd, 'bundle.json');
  writeFileSync(json, JSON.stringify({ ...spec, tasks: [spec.tasks[0], { title: 'No criteria' }] }));
  assert.notEqual(run('bundle', json).status, 0);
  assert.equal(cli('status', '--all').total, 0);
  writeFileSync(json, JSON.stringify(spec));
  const created = cli('bundle', json);
  assert.equal(created.total, 2);
  const [a, b] = created.tickets;
  assert.equal(a.bundle, b.id);
  assert.deepEqual(b.depends, [a.id]);
  assert.equal(b.blocked, 1);
  assert.match(run('go', b.id).stderr, /Dependenc/i);
  assert.match(
    run('ticket', 'Other', '--criteria', 'Check', '--depends', a.id).stderr,
    /final ticket ID/,
  );
  assert.match(run('edit', b.id, '--depends', b.id).stderr, /order/);
  const next = cli('bundle', b.id, '--start', '--budget', '0.5');
  const [first, final] = next.tickets;
  assert.equal(first.state, 'delivered');
  assert.match(first.delivery, /bundle/);
  assert.equal(final.state, 'approval');
  assert.equal(final.risk, 'low');
  assert.ok(final.evidence.assumptions[0].includes('Integer'));
  assert.ok(final.evidence.gates.includes('regression'));
  assert.deepEqual(final.evidence.files, ['answer.cjs', 'notes.txt']);
  assert.ok(!git('branch', '--list', 'relais/demo/integration'));
  const diff = cli('diff', b.id);
  assert.match(diff, /notes.txt/);
  assert.match(diff, /answer.cjs/);
  cli('approve', b.id, '--commit', final.evidence.sha);
  assert.equal(cli('land', b.id).state, 'delivered');
  assert.equal(git('show', 'relais/demo/integration:answer.cjs'), 'module.exports = 42');
  assert.equal(git('show', 'relais/demo/integration:notes.txt'), '42');
  assert.equal(git('show', 'main:answer.cjs'), 'module.exports = 40');
});
test('A duplicate command cannot take over manual work', (t) => {
  const { cli, run, draft } = fixture(t);
  const ticket = draft();
  cli('go', ticket.id, '--manual');
  assert.notEqual(run('go', ticket.id).status, 0);
  assert.notEqual(run('land', ticket.id).status, 0);
  assert.equal(cli('show', ticket.id).ticket.state, 'working');
});
test('The holder corrects a frozen test and keeps the proof of its first failure', (t) => {
  const { cli, run, draft, cwd } = fixture(t, 'normal', false);
  const script = 'node -e "require(\'./tests/answer.cjs\')"';
  cli('init', '--project', 'demo', '--check', script, '--regression', script);
  const { id } = draft('--proof', 'tests', '--scope', 'answer.cjs,tests');
  const { worktree } = cli('go', id, '--manual');
  cli('plan', id, 'Expect the right answer, then give it');
  const git = (...args) => execFileSync('git', ['-C', worktree, ...args], { encoding: 'utf8' }).trim();
  const commit = (message) => {
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  const expects = (n) => {
    mkdirSync(join(worktree, 'tests'), { recursive: true });
    writeFileSync(
      join(worktree, 'tests/answer.cjs'),
      `if (require('../answer.cjs') !== ${n}) throw Error('Expected ${n}');\n`,
    );
  };
  assert.match(run('red', id, '--commit', 'HEAD').stderr, /no frozen test yet/);
  expects(43);
  cli('red', id);
  const first = git('rev-parse', 'HEAD');
  assert.match(run('red', id, '--commit', 'HEAD').stderr, /same in this commit/);
  // The test was wrong: the right answer is 42.
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  expects(42);
  assert.match(run('check', id).stderr, /let its holder accept a new one/);
  const fixed = commit('Expect 42');
  assert.match(run('red', id, '--commit', git('rev-parse', 'HEAD~2')).stderr, /not on the branch/);
  const noted = cli('red', id, '--commit', fixed);
  assert.equal(noted.state, 'working');
  const [note] = cli('show', id).events;
  assert.match(
    note.detail,
    new RegExp(`Frozen test replaced by the one of ${fixed.slice(0, 12)} · tests/answer.cjs`),
  );
  // From now on this version is the frozen one.
  expects(44);
  assert.match(run('check', id).stderr, /frozen test changed/);
  expects(42);
  const done = cli('finish', id, 'The answer is 42');
  assert.equal(done.evidence.red, first);
  assert.equal(done.point.kind, 'delivery');
});
test('The commits that Relais makes by hand are on the disk before it says so', (t) => {
  const { cli, draft, env, tmp, cwd, dir } = fixture(t, 'normal', false);
  const script = 'node -e "require(\'./tests/answer.cjs\')"';
  cli('init', '--project', 'demo', '--check', script, '--regression', script);
  const { id } = draft('--proof', 'tests', '--scope', 'answer.cjs,tests');
  const { worktree } = cli('go', id, '--manual');
  cli('plan', id, 'Expect the right answer, then give it');
  env.RELAIS_TEST_DISK = join(tmp, 'disk');
  const job = join(dir, 'profiles/local/jobs', id);
  const names = { [join(job, 'work.json')]: 'its record', [String([job, cwd])]: 'all of it' };
  const forced = (...args) => {
    writeFileSync(env.RELAIS_TEST_DISK, '');
    cli(...args);
    const lines = readFileSync(env.RELAIS_TEST_DISK, 'utf8').trim().split('\n');
    return lines.map((line) => JSON.parse(line)).map(({ data, paths }) => names[data ?? String(paths)]);
  };
  mkdirSync(join(worktree, 'tests'));
  const test = "if (require('../answer.cjs') !== 42) throw Error('Expected 42');\n";
  writeFileSync(join(worktree, 'tests/answer.cjs'), test);
  assert.deepEqual(forced('red', id), ['all of it', 'its record', 'all of it']);
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  assert.equal(forced('check', id)[0], 'all of it');
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42 // Checked\n');
  // A disk that takes its time holds no command for long. Theirs may have the
  // name of the one that asks it.
  const [programs, asked, theirs] = ['bin', 'asked', 'theirs'].map((name) => join(tmp, name));
  const program = (path, text) => writeFileSync(path, '#!/bin/sh\n' + text, { mode: 0o700 });
  mkdirSync(programs);
  program(join(programs, 'sync'), `echo "$@" > '${theirs}'\n`);
  env.PATH = programs + ':' + env.PATH;
  env.RELAIS_TEST_SYNC = join(tmp, 'slow');
  program(env.RELAIS_TEST_SYNC, `echo "$@" >> '${asked}'\nsleep 12\n`);
  const begun = Date.now();
  assert.deepEqual(forced('stop', id), ['all of it']);
  assert.ok(Date.now() - begun < 10000);
  assert.equal(readFileSync(asked, 'utf8').trim(), ['-f', job, cwd].join(' '));
  assert.ok(!existsSync(theirs));
});
test('Work done by hand goes on once a power cut has emptied its branch', (t) => {
  const { git, cli, draft, cwd } = fixture(t, 'normal', false);
  const { id } = draft('--scope', 'answer.cjs,notes.txt');
  const { worktree, branch } = cli('go', id, '--manual');
  const as = ['-c', 'user.name=Test', '-c', 'user.email=test@localhost'];
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  git('-C', worktree, ...as, 'commit', '-qam', 'The answer');
  // That commit has reached the disk, and not what came next.
  const pages = Array.from({ length: 40 }, (_, n) => `pages/the-page-number-${n}.txt`);
  mkdirSync(join(worktree, 'pages'));
  for (const name of ['notes.txt', ...pages]) writeFileSync(join(worktree, name), '');
  writeFileSync(join(cwd, '.git/refs/heads', branch), '');
  const { state, point } = cli('stop', id);
  assert.equal(state, 'paused');
  assert.match(point.text, /taken back to its last whole commit/);
  // Those that do not fit are counted.
  const [, told, more] = point.text.match(/with nothing to put back · (.+) \(\+(\d+)\)$/m);
  const names = told.split(', ');
  assert.ok(names.includes('notes.txt') && names.length + +more === 41, point.text);
  for (const name of names) assert.ok(['notes.txt', ...pages].includes(name), name);
  assert.equal(cli('go', id, '--manual').worktree, worktree);
  rmSync(join(worktree, 'pages'), { recursive: true });
  writeFileSync(join(worktree, 'notes.txt'), 'Once more\n');
  const done = cli('finish', id, 'The answer is 42');
  assert.equal(done.point.kind, 'delivery');
  assert.equal(git('show', done.evidence.sha + ':answer.cjs'), 'module.exports = 42');
});
test('Work done by hand is saved where it is once its index has gone', (t) => {
  const { git, cli, run, draft, dir } = fixture(t, 'normal', false);
  const { id } = draft();
  for (const [n, left] of [null, '', '\0\0\0\0'].entries()) {
    const { worktree, branch } = cli('go', id, '--manual');
    const file = join(worktree, 'answer.cjs');
    writeFileSync(file, `module.exports = ${n}\n`);
    const index = git('-C', worktree, 'rev-parse', '--path-format=absolute', '--git-path', 'index');
    if (left === null) rmSync(index);
    else writeFileSync(index, left);
    assert.equal(cli('stop', id).state, 'paused');
    assert.equal(git('show', branch + ':answer.cjs'), `module.exports = ${n}`);
    assert.equal(readFileSync(file, 'utf8'), `module.exports = ${n}\n`);
  }
  const names = readdirSync(join(dir, 'profiles/local/jobs', id));
  assert.ok(!names.some((name) => name.startsWith('tree-')), names.join());
  // Nothing tells of a file that came back empty beside all that Git keeps.
  const { worktree } = cli('go', id, '--manual');
  writeFileSync(join(worktree, 'answer.cjs'), '');
  assert.doesNotMatch(cli('stop', id).point.text, /empty/);
  assert.match(run('diff', id).stdout, /^-module\.exports = 40/m);
});
test('A change of more files than a store keeps is delivered, its fullest folder named for them', (t) => {
  const { git, cli, run, draft } = fixture(t, 'normal', false);
  const { id } = draft('--scope', 'answer.cjs,pages');
  const { worktree } = cli('go', id, '--manual');
  mkdirSync(join(worktree, 'pages'));
  for (let n = 0; n < 520; n++) writeFileSync(join(worktree, 'pages', n + '.txt'), `Page ${n}\n`);
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  const { point, evidence } = cli('finish', id, 'The answer is 42, on every page');
  assert.equal(point.kind, 'delivery');
  assert.deepEqual(evidence.files, ['answer.cjs', 'pages/ (520)']);
  assert.match(run('diff', id).stdout, /^\+Page 519$/m);
  cli('approve', id, '--commit', evidence.sha);
  assert.equal(cli('land', id).state, 'delivered');
  assert.equal(git('show', 'relais/demo/integration:pages/519.txt'), 'Page 519');
});
test('A worktree that has lost its link leaves other repositories alone', (t) => {
  const { git, cli, run, draft, cwd, dir } = fixture(t, 'normal', false);
  const { id } = draft();
  const { worktree, branch } = cli('go', id, '--manual');
  const as = ['-c', 'user.name=Test', '-c', 'user.email=test@localhost'];
  git('-C', worktree, ...as, 'commit', '-q', '--allow-empty', '-m', 'The answer');
  const last = git('rev-parse', branch);
  rmSync(join(cwd, '.git/objects', last.slice(0, 2), last.slice(2)), { force: true });
  rmSync(join(worktree, '.git'));
  const answer = join(worktree, 'answer.cjs');
  // The one around it, then one that someone made in its place.
  for (const [top, refused] of [
    [dir, /Unexpected worktree/],
    [worktree, /Work branch changed/],
  ]) {
    git('init', '-q', top);
    git('-C', top, 'add', answer);
    git('-C', top, ...as, 'commit', '-q', '-m', 'Another');
    const lock = join(top, '.git/index.lock');
    writeFileSync(lock, '');
    writeFileSync(answer, '');
    assert.match(run('stop', id).stderr, refused);
    assert.ok(existsSync(lock));
    assert.equal(readFileSync(answer, 'utf8'), '');
    writeFileSync(answer, 'module.exports = 41\n');
  }
});
test('A branch put right is told of, even where its worktree is on another one', (t) => {
  const { git, cli, draft, cwd } = fixture(t, 'normal', false);
  const { id } = draft();
  const { worktree, branch } = cli('go', id, '--manual');
  const as = ['-c', 'user.name=Test', '-c', 'user.email=test@localhost'];
  const commit = (text) => {
    writeFileSync(join(worktree, 'answer.cjs'), text);
    git('-C', worktree, ...as, 'commit', '-qam', 'The answer');
    return git('rev-parse', branch);
  };
  const [first, last] = [commit('module.exports = 41\n'), commit('module.exports = 42\n')];
  git('-C', worktree, 'switch', '-q', '-c', 'attempt');
  rmSync(join(cwd, '.git/objects', last.slice(0, 2), last.slice(2)), { force: true });
  const { state, point } = cli('stop', id);
  assert.equal(state, 'paused');
  assert.match(point.text, /taken back to its last whole commit/);
  assert.match(point.text, /Work branch changed/);
  assert.equal(git('rev-parse', branch), first);
  git('-C', worktree, 'switch', '-qf', branch);
  assert.equal(git('-C', worktree, 'status', '--porcelain'), '');
});
test('A branch that Git keeps without a log of its own is never taken back to its base', (t) => {
  const before = process.env.GIT_DEFAULT_REF_FORMAT;
  process.env.GIT_DEFAULT_REF_FORMAT = 'reftable';
  t.after(() => {
    if (before === undefined) delete process.env.GIT_DEFAULT_REF_FORMAT;
    else process.env.GIT_DEFAULT_REF_FORMAT = before;
  });
  const { git, cli, run, draft, cwd } = fixture(t, 'normal', false);
  if (!existsSync(join(cwd, '.git/reftable'))) return t.skip('Git has no such form here');
  const { id } = draft();
  const { worktree, branch } = cli('go', id, '--manual');
  const as = ['-c', 'user.name=Test', '-c', 'user.email=test@localhost'];
  for (const n of [41, 42]) {
    writeFileSync(join(worktree, 'answer.cjs'), `module.exports = ${n}\n`);
    git('-C', worktree, ...as, 'commit', '-qam', `The answer is ${n}`);
  }
  const last = git('rev-parse', branch);
  rmSync(join(cwd, '.git/objects', last.slice(0, 2), last.slice(2)), { force: true });
  assert.notEqual(run('stop', id).status, 0);
  assert.equal(git('rev-parse', branch), last);
});
test('Work finished by hand on a base that conflicts with it is on the disk once refused', (t) => {
  const { git, cli, run, draft, env, tmp, cwd } = fixture(t, 'normal', false);
  const { id } = draft();
  const { worktree } = cli('go', id, '--manual');
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 41\n');
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qam', 'Nearly');
  env.RELAIS_TEST_DISK = join(tmp, 'disk');
  const refused = run('finish', id, 'The answer is 42').stderr;
  assert.match(refused, /conflicts with this work in answer\.cjs/);
  const lines = readFileSync(env.RELAIS_TEST_DISK, 'utf8').trim().split('\n');
  assert.ok(JSON.parse(lines.at(-1)).paths?.includes(cwd), lines.at(-1));
});
test('A base change invalidates approval. The work is verified again without inference', (t) => {
  const { git, cli, run, cwd } = fixture(t, 'normal', false);
  let x = cli('quick', 'The answer', '--scope', 'answer.cjs');
  assert.equal(x.state, 'approval');
  // The delivery takes the new base in by itself, and so does a check asked for.
  for (const [n, command] of ['land', 'recheck'].entries()) {
    if (command === 'land') cli('approve', x.id, '--commit', x.evidence.sha);
    writeFileSync(join(cwd, `new${n}.txt`), 'A base change\n');
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', 'New requirement');
    const again = cli(command, x.id);
    assert.equal(again.state, 'approval', command);
    assert.notEqual(again.evidence.sha, x.evidence.sha);
    assert.equal(again.evidence.approval, undefined);
    assert.equal(again.usage.requests, x.usage.requests);
    assert.equal(cli('runs', x.id).length, 1);
    assert.notEqual(run('approve', x.id, '--commit', x.evidence.sha).status, 0);
    assert.equal(git('branch', '--list', 'relais/demo/integration'), '');
    x = again;
  }
  cli('approve', x.id, '--commit', x.evidence.sha);
  assert.equal(cli('land', x.id).state, 'delivered');
  assert.equal(git('show', 'relais/demo/integration:new1.txt'), 'A base change');
});
test('The verified commands are bound to the commit and destination', (t) => {
  const { cli, run, git } = fixture(t, 'normal', false);
  const x = cli('quick', 'Answer', '--scope', 'answer.cjs');
  cli('approve', x.id, '--commit', x.evidence.sha);
  cli('init', '--project', 'demo', '--check', 'false');
  assert.match(run('land', x.id).stderr, /Project commands/);
  assert.equal(git('branch', '--list', 'relais/demo/integration'), '');
  assert.match(run('recheck', x.id).stderr, /Failed check/);
  assert.equal(cli('show', x.id).ticket.state, 'paused');
});
for (const delivery of ['github', 'gitlab'])
  test(
    delivery + ' · publish after approval, failed pipeline, new checks and a merge on the right SHA',
    (t) => {
      const { cwd, cli, run, git, env } = fixture(t);
      const remote = join(cwd, '..', 'origin.git'),
        file = join(cwd, '..', 'request.json'),
        binDir = join(cwd, '..', 'cli');
      mkdirSync(binDir);
      symlinkSync(
        resolve('tests/fixtures/forge.mjs'),
        join(binDir, delivery === 'github' ? 'gh' : 'glab'),
      );
      env.PATH = binDir + ':' + env.PATH;
      env.RELAIS_FORGE_FILE = file;
      git('init', '--bare', '-q', remote);
      git('remote', 'add', 'origin', remote);
      git('config', 'user.name', 'Dev');
      git('config', 'user.email', 'dev@example.test');
      // One host with a plan to approve first, the other on the default path.
      const guided = delivery === 'github';
      cli('init', '--project', 'demo', '--delivery', delivery, '--flow', guided ? 'guided' : 'plain');
      const item = cli('quick', 'The answer', '--scope', 'answer.cjs', '--risk', 'high');
      const id = item.id;
      assert.equal(item.state, guided ? 'waiting' : 'approval');
      const ready = guided ? cli('approve', id, '--start') : item;
      assert.equal(ready.point.kind, 'delivery');
      assert.equal(git('ls-remote', 'origin'), '');
      assert.ok(!existsSync(file));
      cli('approve', id, '--commit', ready.evidence.sha);
      const live = cli('land', id);
      assert.equal(live.point.kind, 'forge');
      // One delivery commit on the base: the verified tree, the ticket title
      // and the repository identity, never the working snapshots.
      const published = () => git('ls-remote', 'origin').split(/\s/)[0];
      const first = published();
      assert.notEqual(first, ready.evidence.sha);
      assert.equal(git('rev-parse', first + ':'), git('rev-parse', ready.evidence.sha + ':'));
      assert.equal(git('rev-parse', first + '^'), git('rev-parse', 'main'));
      assert.equal(git('log', '-1', '--format=%s', first), 'The answer');
      assert.equal(git('log', '-1', '--format=%an <%ae>', first), 'Dev <dev@example.test>');
      assert.equal(cli('sync', id).state, 'open');
      const meta = JSON.parse(readFileSync(file, 'utf8'));
      assert.ok(meta.draft);
      assert.equal(meta.base, 'main');
      assert.notEqual(run('sync', id, '--retry').status, 0);
      writeFileSync(file, JSON.stringify({ ...meta, status: 'red' }));
      const failed = cli('sync', id, '--retry', '--reason', 'Revise the note');
      assert.equal(failed.state, 'paused');
      assert.equal(failed.evidence, undefined);
      const manual = cli('go', id, '--manual');
      writeFileSync(join(manual.worktree, 'answer.cjs'), 'module.exports = 42 // fixed\n');
      assert.equal(cli('finish', id, 'Fixed').state, 'review');
      const approval = cli('review', id);
      assert.equal(approval.point.kind, 'delivery');
      assert.notEqual(approval.evidence.sha, ready.evidence.sha);
      cli('approve', id, '--commit', approval.evidence.sha);
      cli('land', id);
      // The corrected delivery replaces the first one on the same branch.
      assert.equal(git('ls-remote', 'origin').trim().split('\n').length, 1);
      assert.notEqual(published(), first);
      assert.equal(git('rev-parse', published() + ':'), git('rev-parse', approval.evidence.sha + ':'));
      assert.equal(git('rev-parse', published() + '^'), git('rev-parse', 'main'));
      writeFileSync(file, JSON.stringify({ ...meta, status: 'merged', sha: ready.evidence.sha }));
      assert.match(run('sync', id).stderr, /changed/);
      writeFileSync(file, JSON.stringify({ ...meta, status: 'merged' }));
      const done = cli('sync', id);
      assert.equal(done.state, 'delivered');
      assert.equal(done.delivery, meta.url);
      assert.equal(git('status', '--porcelain'), '');
    },
  );
test('Agents are open sessions with a few guards. A long dossier is handed over as a file', (t) => {
  const { tmp, cwd, git, cli, run, draft, env } = fixture(t);
  cli('tune', '--flow', 'guided');
  env.FAKE_CLAUDE_RECORD = join(tmp, 'seen');
  const seen = () => {
    const data = JSON.parse(readFileSync(join(tmp, 'seen.worker.json'), 'utf8'));
    rmSync(join(tmp, 'seen.worker.json'));
    return data;
  };
  // Later launches only show how the session starts: the fix already landed.
  const launch = () =>
    run(
      'ticket',
      'Again',
      '--criteria',
      'Return 42',
      '--scope',
      'answer.cjs',
      '--scope',
      'big.cjs',
      '--start',
    );
  const flag = (list, name) => list[list.indexOf(name) + 1];
  writeFileSync(join(cwd, 'AGENTS.md'), 'Project conventions\n'.repeat(360));
  writeFileSync(join(cwd, 'big.cjs'), ('// ' + 'filler '.repeat(9) + '\n').repeat(300));
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', 'Context');
  const go = () => draft('--scope', 'big.cjs', '--start').state;
  assert.equal(go(), 'delivered');
  const open = seen();
  // Claude Code truncates hook output above 10,000 characters.
  assert.ok(open.opening.length < 9000, 'opening message of ' + open.opening.length);
  const file = /The ticket is in the file (.+?)\. Read it whole/.exec(open.opening)[1];
  const dossier = readFileSync(file, 'utf8');
  assert.ok(dossier.length > 9000 && dossier.includes('"title":"Expected result"'));
  for (const sealed of ['--tools', '--setting-sources', '--disable-slash-commands', '--restricted'])
    assert.ok(!open.args.includes(sealed), sealed);
  assert.ok(open.args.includes('--strict-mcp-config'));
  // Nothing a ticket would not use is paid for at the start of its session.
  assert.match(flag(open.args, '--disallowedTools'), /^Artifact,AskUserQuestion,/);
  assert.equal(open.agents, 'open');
  assert.equal(open.source, cwd);
  assert.equal(open.rules, null);
  const settings = JSON.parse(flag(open.args, '--settings'));
  assert.equal(settings.hooks.PreToolUse[0].matcher, 'Edit|Write|MultiEdit|NotebookEdit|Bash');
  // Its own files are read without asking, and nothing else is allowed.
  const [check, ...files] = settings.permissions.allow;
  assert.equal(check, 'mcp__relais__check');
  assert.ok(files.length && files.every((rule) => rule.startsWith(`Read(/${env.RELAIS_HOME}/`)), files);
  assert.equal(settings.skillOverrides.schedule, 'name-only');
  cli('tune', '--agents', 'full');
  launch();
  const full = seen().args;
  assert.ok(!full.includes('--strict-mcp-config') && !full.includes('--disallowedTools'));
  cli('tune', '--agents', 'sealed');
  launch();
  const sealed = seen();
  assert.match(sealed.opening, /The ticket is in the file/);
  assert.equal(flag(sealed.args, '--tools'), 'Read,Grep,Glob,Edit,Write,mcp__relais__check');
  assert.ok(sealed.args.includes('--restricted') && sealed.args.includes('--setting-sources'));
  assert.equal(sealed.agents, null);
  assert.equal(sealed.rules, '1');
});
test('A ticket names its own model and effort, and the project those of the review', (t) => {
  const { tmp, cli, run, draft, env } = fixture(t);
  cli('tune', '--flow', 'guided');
  env.FAKE_CLAUDE_RECORD = join(tmp, 'seen');
  const pair = (role) => {
    const { args } = JSON.parse(readFileSync(join(tmp, 'seen.' + role + '.json'), 'utf8'));
    return [args[args.indexOf('--model') + 1], args[args.indexOf('--effort') + 1]];
  };
  cli('init', '--project', 'demo', '--review-model', 'haiku', '--review-effort', 'low');
  const { id } = draft('--high', '--model', 'sonnet', '--effort', 'medium');
  assert.deepEqual([cli('show', id).ticket.model, cli('show', id).ticket.effort], ['sonnet', 'medium']);
  assert.match(run('show', id).stdout, /Model · sonnet · medium/);
  assert.equal(cli('go', id).point.kind, 'plan');
  assert.equal(cli('approve', id, '--start').state, 'approval');
  assert.deepEqual(['plan', 'worker', 'review'].map(pair), [
    ['sonnet', 'medium'],
    ['sonnet', 'medium'],
    ['haiku', 'low'],
  ]);
  // Without its own, a ticket runs with the project's; the review keeps what is set apart for it.
  cli('init', '--project', 'demo', '--review-model', '', '--model', 'opus', '--effort', 'high');
  const plain = draft('--high', '--scope', 'answer.cjs');
  assert.equal(plain.model, undefined);
  cli('go', plain.id);
  cli('approve', plain.id, '--start');
  assert.deepEqual(
    [pair('worker'), pair('review')],
    [
      ['opus', 'high'],
      ['opus', 'low'],
    ],
  );
  // The ticket's own choice can be changed or dropped while it is not running.
  const later = draft('--model', 'sonnet');
  assert.equal(cli('edit', later.id, '--model', '', '--effort', 'xhigh').model, undefined);
  assert.equal(cli('show', later.id).ticket.effort, 'xhigh');
  for (const wrong of [
    ['--model', '-p'],
    ['--effort', 'huge'],
  ])
    assert.equal(
      run('ticket', 'Other', '--criteria', 'Return 42', '--scope', 'answer.cjs', ...wrong).status,
      1,
    );
});
test('A project hands its instructions to every agent, from a file kept outside the repository', (t) => {
  const { tmp, cli, run, draft, env } = fixture(t);
  cli('tune', '--flow', 'guided');
  env.FAKE_CLAUDE_RECORD = join(tmp, 'seen');
  const rules = join(tmp, 'CLAUDE.md');
  const given = (role) => {
    const { args } = JSON.parse(readFileSync(join(tmp, 'seen.' + role + '.json'), 'utf8'));
    const at = args.indexOf('--append-system-prompt');
    return at < 0 ? undefined : args[at + 1];
  };
  assert.equal(run('init', '--project', 'demo', '--instructions', rules).status, 1);
  writeFileSync(rules, 'x'.repeat(24001));
  assert.match(run('init', '--project', 'demo', '--instructions', rules).stderr, /24,000/);
  writeFileSync(rules, '\nCommit subjects name the ticket of the client.\n');
  cli('init', '--project', 'demo', '--instructions', rules);
  assert.equal(cli('doctor', '--project', 'demo').instructions, rules);
  const { id } = draft('--high');
  cli('go', id);
  cli('approve', id, '--start');
  for (const role of ['plan', 'worker', 'review'])
    assert.equal(
      given(role),
      'Instructions of the project, read from ' +
        rules +
        '. Follow them as you follow the rules of the repository.\n\nCommit subjects name the ticket of the client.',
    );
  // A file gone missing stops the launch before the ticket is claimed.
  rmSync(rules);
  const next = draft('--scope', 'answer.cjs');
  assert.match(run('go', next.id).stderr, /instructions cannot be read/);
  assert.equal(cli('show', next.id).ticket.state, 'open');
  cli('init', '--project', 'demo', '--instructions', '');
  rmSync(join(tmp, 'seen.worker.json'));
  cli('go', next.id);
  assert.equal(given('worker'), undefined);
});
test('A repository that holds the Relais state is not the project of its folders', (t) => {
  const { tmp, env } = fixture(t);
  const group = join(tmp, 'group');
  mkdirSync(join(group, 'api'), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: tmp });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: join(group, 'api') });
  const out = spawnSync(bin, ['init', '--space', 'Studio', '--json'], {
    cwd: group,
    env,
    encoding: 'utf8',
  });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual((({ space, path }) => ({ space, path }))(JSON.parse(out.stdout)), {
    space: 'Studio',
    path: group,
  });
});
test('A published delivery is named by the recipe, then the session, then the ticket', (t) => {
  const { tmp, cli, git, draft, env } = fixture(t, 'normal', false);
  const binDir = join(tmp, 'cli'),
    remote = join(tmp, 'origin.git');
  mkdirSync(binDir);
  symlinkSync(resolve('tests/fixtures/forge.mjs'), join(binDir, 'glab'));
  env.PATH = binDir + ':' + env.PATH;
  env.RELAIS_FORGE_FILE = join(tmp, 'request.json');
  git('init', '--bare', '-q', remote);
  git('remote', 'add', 'origin', remote);
  cli('init', '--project', 'demo', '--delivery', 'gitlab', '--flow', 'guided');
  const ship = (names) => {
    env.FAKE_CLAUDE_NAMES = JSON.stringify(names);
    const ready = draft('--start');
    assert.equal(ready.point.kind, 'delivery');
    cli('approve', ready.id, '--commit', ready.evidence.sha);
    assert.equal(cli('land', ready.id).point.kind, 'forge');
    return ready.id;
  };
  const subject = (branch) =>
    git('log', '-1', '--format=%s', git('ls-remote', 'origin', branch).split(/\s/)[0]);
  ship({ commit: 'fix(answer): AD-1 return 42', branch: 'fix/AD-1-answer' });
  assert.equal(subject('refs/heads/fix/AD-1-answer'), 'fix(answer): AD-1 return 42');
  cli(
    'init',
    '--project',
    'demo',
    '--commit-subject',
    'chore: {title}',
    '--branch-name',
    'chore/{slug}',
  );
  ship({ commit: 'fix(answer): AD-2 return 42', branch: 'fix/AD-2-answer' });
  assert.equal(subject('refs/heads/chore/expected-result'), 'chore: Expected result');
  assert.equal(git('ls-remote', 'origin', 'refs/heads/fix/AD-2-answer'), '');
  // The base, a taken name or several lines are never used.
  cli('init', '--project', 'demo', '--commit-subject', '', '--branch-name', '');
  const id = ship({ commit: 'two\nlines', branch: 'main' });
  assert.equal(subject('refs/heads/relais/demo/' + id), 'Expected result');
  assert.equal(git('ls-remote', 'origin', 'refs/heads/main'), '');
});
for (const [template, name] of [
  ['', 'Expected result'],
  ['chore({project}): {title}', 'chore(demo): Expected result'],
])
  test(`A local delivery is named ${name}, with its ticket below`, (t) => {
    const { cli, git, draft } = fixture(t);
    cli('init', '--project', 'demo', '--commit-subject', template);
    const { id, state } = draft('--start');
    assert.equal(state, 'delivered');
    const log = ['log', '--format=%s %(trailers:key=Relais-Ticket)', 'main..relais/demo/integration'];
    assert.equal(git(...log), `${name} Relais-Ticket: ${id}`);
  });
test('Dry run creates no calls, tickets or worktrees. Large instructions exclude express', (t) => {
  const { cwd, git, cli, run } = fixture(t);
  const preview = () =>
    cli('quick', 'The answer', '--scope', 'answer.cjs', '--dry-run', '--budget', '0.5');
  assert.match(preview().mode, /one-request/);
  assert.equal(preview().budgetRemaining, 0.5);
  assert.equal(cli('status', '--all').total, 0);
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
  writeFileSync(join(cwd, 'AGENTS.md'), 'Project conventions\n'.repeat(360));
  git('add', 'AGENTS.md');
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', 'Conventions');
  assert.match(preview().mode, /tools/);
  const open = cli('quick', 'The answer', '--scope', 'answer.cjs', '--no-run');
  assert.ok(cli('go', open.id, '--dry-run').simulation);
  assert.equal(cli('show', open.id).ticket.state, 'open');
  assert.match(run('go', open.id, '--no-run').stderr, /--no-run/);
  assert.match(run('bench', '--real', '--budget', '1', '--dry-run').stderr, /Preview/);
  assert.equal(cli('go', open.id).state, 'delivered');
  assert.deepEqual(
    cli('runs', open.id).map((r) => r.role),
    ['worker'],
  );
});
test('The queue only takes started tickets in order and stops at the combined budget', (t) => {
  const { cli, git, draft } = fixture(t, 'queue');
  const unrelated = draft('--priority', '1');
  let prior;
  const expected = [];
  for (let n = 1; n <= 3; n++) {
    const current = draft('--scope', 'note' + n + '.txt', ...(prior ? ['--depends', prior] : []));
    cli('launch', current.id);
    expected.push(current.id);
    prior = current.id;
  }
  const first = cli('queue', '--budget', '0.04');
  assert.deepEqual(
    first.tickets.map((x) => x.id),
    expected.slice(0, 2),
  );
  assert.equal(first.spent, 0.04);
  const second = cli('queue', '--budget', '0.04');
  assert.deepEqual(
    second.tickets.map((x) => x.id),
    expected.slice(2),
  );
  assert.equal(cli('show', unrelated.id).ticket.state, 'open');
  assert.equal(cli('queue', '--budget', '0.5').total, 0);
  for (let n = 1; n <= 3; n++)
    assert.equal(git('show', 'relais/demo/integration:note' + n + '.txt'), 'OK');
});
test('An incompatible flag never calls the model or creates a ticket', (t) => {
  const { run, cli } = fixture(t);
  for (const args of [
    ['review', 'R-1234567890', '--manual'],
    ['consult', 'R-1234567890', '--manual'],
    ['quick', 'test', '--scope', 'answer.cjs', '--manual', '--background'],
    ['queue', '--dry-run', '--budget', '1'],
    ['bench', '--manual', '--real', '--budget', '1'],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /compatible launch command|Preview unavailable/);
  }
  assert.equal(cli('status', '--all').total, 0);
});
test('Checking a clean base uses no ticket or model and leaves the checkout alone', (t) => {
  const { git, cwd, cli, run } = fixture(t);
  const before = git('worktree', 'list', '--porcelain');
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 42\n');
  const red = run('verify');
  assert.equal(red.status, 1);
  assert.match(red.stderr, /Base checks failed/);
  assert.equal(git('worktree', 'list', '--porcelain'), before);
  cli(
    'init',
    '--project',
    'demo',
    '--check',
    'node --check answer.cjs',
    '--regression',
    'node --check answer.cjs',
  );
  const green = cli('verify');
  assert.equal(green.modelRequests, 0);
  assert.equal(green.controls.length, 1);
  assert.equal(green.base, git('rev-parse', 'main'));
  assert.equal(git('worktree', 'list', '--porcelain'), before);
  assert.equal(readFileSync(join(cwd, 'answer.cjs'), 'utf8'), 'module.exports = 42\n');
  assert.equal(cli('status', '--all').total, 0);
});
test('A check reaches a server it starts itself by the name localhost in the sandbox', (t) => {
  if (spawnSync('bwrap', ['--unshare-all', '--ro-bind', '/', '/', '/bin/true']).status !== 0)
    return t.skip('Bubblewrap unavailable');
  const { cli } = fixture(t);
  const probe =
    "node -e \"const n=require('net');const s=n.createServer(c=>c.end('ok')).listen(0,'localhost',()=>n.connect(s.address().port,'localhost').on('data',()=>process.exit(0)).on('error',()=>process.exit(1)))\"";
  cli('init', '--project', 'demo', '--check', probe, '--regression', probe);
  const green = cli('verify');
  assert.equal(green.sandbox, 'linux');
  assert.equal(green.controls.length, 1);
});
test('A check whose program the sandbox does not show says so, with what to do', (t) => {
  if (spawnSync('bwrap', ['--unshare-all', '--ro-bind', '/', '/', '/bin/true']).status !== 0)
    return t.skip('Bubblewrap unavailable');
  const { tmp, cli, run, env } = fixture(t);
  // As a version manager does, in a folder of the person.
  const own = join(tmp, 'own');
  mkdirSync(own);
  writeFileSync(join(own, 'probe'), '#!/bin/sh\n', { mode: 0o755 });
  env.PATH += ':' + own;
  cli('init', '--project', 'demo', '--check', 'probe --all', '--regression', 'probe --all');
  const { status, stderr } = run('verify');
  assert.equal(status, 1);
  assert.match(stderr, /unavailable · .*probe is installed where the sandbox does not look\./s);
  // The command it gives works as it is, even with dependencies mounted.
  cli('init', '--project', 'demo', '--deps', 'node_modules');
  cli(...stderr.match(/claude-relais (init --trusted[ a-z-]*)\./)[1].split(' '));
});
test('A finding creates one separate draft only on request', (t) => {
  const { cli, run, draft } = fixture(t, 'finding');
  cli('tune', '--flow', 'guided');
  const t1 = draft();
  const done = cli('go', t1.id);
  assert.equal(done.state, 'delivered');
  assert.equal(done.findings.length, 1);
  assert.equal(cli('status', '--all').total, 1);
  assert.equal(cli('status', '--findings').tickets[0].id, t1.id);
  const args = ['follow', t1.id, '1', '--scope', 'src', '--criteria', 'Display the date'];
  const next = cli(...args);
  assert.equal(next.state, 'open');
  assert.equal(next.started, false);
  assert.equal(next.usage.requests, 0);
  assert.equal(next.title, done.findings[0]);
  assert.deepEqual(next.depends, [t1.id]);
  assert.equal(cli('show', t1.id).followups['1'], next.id);
  assert.equal(run(...args).status, 1);
  assert.equal(cli('status', '--all').total, 2);
  assert.equal(cli('status', '--ready').total, 0);
});
test('Parent conversation receives one update for the right topic on the next prompt', (t) => {
  const { cli, env, cwd } = fixture(t);
  const parent = resolve(cwd, '..');
  const launch = (topic) => spawnSync(bin, ['--name', topic], { cwd: parent, env, encoding: 'utf8' });
  assert.equal(launch('catalogue').status, 0);
  assert.equal(launch('unrelated').status, 0);
  const result = cli('quick', 'Choose 42', '--scope', 'answer.cjs', '--topic', 'catalogue');
  const prompt = (topic, direct = false) =>
    spawnSync(bin, ['__hook', 'prompt'], {
      cwd: parent,
      env: { ...env, RELAIS_TOPIC: topic, RELAIS_CWD: parent, RELAIS_DIRECT: direct ? '1' : '0' },
      input: '{"session_id":"trial","prompt":"quick update"}',
      encoding: 'utf8',
    }).stdout;
  assert.equal(prompt('unrelated'), '');
  assert.equal(prompt('catalogue', true), '');
  const first = prompt('catalogue');
  assert.ok(first.includes(result.id));
  assert.match(first, /Delivered/);
  assert.equal(prompt('catalogue'), '');
});
// A longer one goes to a file, and costs a request more to read there.
test('Command output stays whole up to the same length as in Claude Code alone', (t) => {
  const { cli, run, env } = fixture(t);
  const cap = () => JSON.parse(run('--dry-run').stdout).cap;
  delete env.BASH_MAX_OUTPUT_LENGTH;
  assert.equal(cap(), '30000');
  assert.equal(cli('tune').workerOutput, 30000);
  cli('tune', '--lead-output', '8000');
  assert.equal(cap(), '8000');
  env.BASH_MAX_OUTPUT_LENGTH = '50000';
  assert.equal(cap(), '50000');
});
test('A conversation pays for guessed replies only when the person asked for them', (t) => {
  const { run, env } = fixture(t);
  const guess = (...args) => JSON.parse(run('--dry-run', ...args).stdout).suggestions;
  delete env.CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION;
  assert.equal(guess(), 'false');
  assert.equal(guess('--direct'), undefined);
  mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true });
  const settings = join(env.CLAUDE_CONFIG_DIR, 'settings.json');
  writeFileSync(settings, JSON.stringify({ promptSuggestionEnabled: true }));
  assert.equal(guess(), undefined);
  writeFileSync(settings, '{}');
  env.CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION = 'true';
  assert.equal(guess(), 'true');
});
// The variables that set how long Claude Code keeps its caches.
const cacheVariables = [
  'CLAUDE_CODE_PROMPT_CACHE_TTL',
  'CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL',
  'ENABLE_PROMPT_CACHING_1H',
];
const save = (value, ...path) => {
  mkdirSync(join(...path.slice(0, -1)), { recursive: true });
  writeFileSync(join(...path), JSON.stringify(value));
};
test('The cache durations chosen in Claude Code stay', (t) => {
  const { tmp, cwd, git, cli, run, draft, env } = fixture(t);
  for (const name of cacheVariables) delete env[name];
  const from = (folder, ...args) =>
    JSON.parse(execFileSync(bin, args, { cwd: folder, env, encoding: 'utf8' }));
  const inside = join(cwd, 'src');
  mkdirSync(inside);
  // The diagnosis says the same, from any folder of the project.
  const last = () => {
    const { ttl, subagentTTL } = from(cwd, '--dry-run');
    const said = from(inside, 'doctor', '--json');
    assert.deepEqual([said.sessionTTL, said.subagentTTL], [ttl, subagentTTL]);
    return [ttl, subagentTTL];
  };
  // What a conversation asks for: a variable wins over every setting.
  const asked = () => JSON.parse(run('--fresh').stdout).caches;
  const user = (own) => save(own, env.CLAUDE_CONFIG_DIR, 'settings.json');
  assert.deepEqual(last(), ['1h', '5m']);
  assert.deepEqual(asked(), ['1h', null, null]);
  user({ promptCacheTtl: '5m', subagentPromptCacheTtl: '1h' });
  assert.deepEqual(last(), ['5m', '1h']);
  assert.deepEqual(asked(), [null, null, null]);
  // Those of the project come before the person's.
  save({ subagentPromptCacheTtl: '5m' }, cwd, '.claude', 'settings.json');
  assert.deepEqual(last(), ['5m', '5m']);
  // Linked worktrees share the local settings of the main checkout.
  const copy = join(tmp, 'copy');
  git('worktree', 'add', '-q', '--detach', copy);
  save({ promptCacheTtl: '1h' }, cwd, '.claude', 'settings.local.json');
  assert.equal(from(copy, '--dry-run').ttl, '1h');
  rmSync(join(cwd, '.claude'), { recursive: true });
  // Chosen in Relais, they stand until they are left to Claude Code again.
  cli('tune', '--ttl', '1h', '--subagent-ttl', '5m', '--agent-ttl', '1h');
  assert.deepEqual(last(), ['1h', '5m']);
  assert.deepEqual(asked(), ['1h', '5m', null]);
  // Claude Code puts the variables of its settings over all others.
  user({ env: { CLAUDE_CODE_PROMPT_CACHE_TTL: '5m' }, subagentPromptCacheTtl: '1h' });
  assert.deepEqual(last(), ['5m', '5m']);
  const { agentTTL } = cli(
    'tune',
    ...['ttl', 'subagent-ttl', 'agent-ttl'].flatMap((k) => ['--' + k, 'default']),
  );
  assert.equal(agentTTL, '5m');
  assert.deepEqual(last(), ['5m', '1h']);
  // The agent of a ticket reads the same settings: a variable left by the
  // conversation that launched it would win over them.
  env.FAKE_CLAUDE_RECORD = join(tmp, 'seen');
  env.CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL = '5m';
  env.ENABLE_PROMPT_CACHING_1H = '1';
  cli('go', draft('--route', 'delegated').id);
  const { caches } = JSON.parse(readFileSync(join(tmp, 'seen.worker.json'), 'utf8'));
  assert.deepEqual(caches, ['5m', null, null]);
});
// Five minutes are cheaper to write, but the whole context is written again
// after each longer wait.
test('Subagents that wait for builds keep their cache an hour', (t) => {
  const { cwd, env } = fixture(t);
  for (const name of cacheVariables) delete env[name];
  const open = (folder = cwd, ...args) =>
    JSON.parse(execFileSync(bin, ['--dry-run', ...args], { cwd: folder, env, encoding: 'utf8' }));
  const history = (folder) =>
    join(env.CLAUDE_CONFIG_DIR, 'projects', folder.replace(/[^A-Za-z0-9]/g, '-'), randomUUID());
  const { root } = open();
  // Each request adds 2,000 tokens to the 100,000 of the first one.
  const after = (requests, seconds, said = 0, folder = root) => {
    const rows = Array.from({ length: requests }, (_, i) => ({
      type: 'assistant',
      isSidechain: true,
      requestId: 'r' + i,
      timestamp: new Date(Date.UTC(2026, 1, 1) + i * seconds * 1000).toISOString(),
      message: {
        model: 'synthetic',
        content: [{ type: 'text', text: 'x'.repeat(said) }],
        usage: {
          cache_read_input_tokens: i && 98000 + i * 2000,
          cache_creation_input_tokens: i ? 2000 : 100000,
        },
      },
    }));
    const session = history(folder);
    const agents = join(session, 'subagents', 'workflows');
    mkdirSync(agents, { recursive: true });
    writeFileSync(join(agents, 'agent-one.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n'));
    const { subagentTTL } = open();
    if (folder === root) rmSync(session, { recursive: true });
    return subagentTTL;
  };
  assert.equal(after(40, 30), '5m');
  assert.equal(after(40, 600), '1h');
  // A long transcript counts as well.
  assert.equal(after(40, 600, 30000), '1h');
  // Too few of them tell nothing, and neither duration outlasts longer waits.
  assert.equal(after(20, 600), '5m');
  assert.equal(after(40, 4000), '5m');
  // A direct conversation works in the folder it was opened from.
  const inside = join(root, 'src');
  mkdirSync(inside);
  assert.equal(after(40, 600, 0, inside), '5m');
  assert.equal(open(inside).subagentTTL, '5m');
  assert.equal(open(inside, '--direct').subagentTTL, '1h');
  // The hour is only asked for where nothing else was chosen.
  const asked = () => {
    const out = spawnSync(bin, ['--direct'], { cwd: inside, env, encoding: 'utf8', timeout: 30000 });
    return JSON.parse(out.stdout).caches;
  };
  assert.deepEqual(asked(), ['1h', null, '1']);
  save({ subagentPromptCacheTtl: '5m' }, env.CLAUDE_CONFIG_DIR, 'settings.json');
  assert.equal(open(inside, '--direct').subagentTTL, '5m');
  assert.deepEqual(asked(), ['1h', null, null]);
});
test('A conversation keeps the model and effort chosen in Claude Code', (t) => {
  const { cli, run, env } = fixture(t);
  const pair = (...args) => {
    const { model, effort } = JSON.parse(run('--dry-run', ...args).stdout);
    return [model, effort];
  };
  const none = [undefined, undefined];
  assert.deepEqual(pair(), none);
  // Those of the project are for its agents.
  cli('tune', '--model', 'sonnet', '--effort', 'low');
  cli('init', '--project', 'demo', '--model', 'haiku');
  assert.deepEqual(pair(), none);
  assert.deepEqual(pair('--model', 'fable', '--effort=max'), ['fable', 'max']);
  const started = JSON.parse(run('--name', 'Prices', '--fresh').stdout).args;
  assert.ok(!started.includes('--model') && !started.includes('--effort'), started.join(' '));
  // Resumed, it keeps the model picked with /model in the session.
  const { latest } = cli('topics', 'Prices');
  const folder = join(env.CLAUDE_CONFIG_DIR, 'projects', 'example');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, latest + '.jsonl'), '');
  const resumed = JSON.parse(run('--name', 'Prices', '--from-session', latest).stdout).args;
  assert.ok(resumed.includes('--resume') && !resumed.includes('--model'), resumed.join(' '));
});
test('An agent without a named model runs as Claude Code would for the person', (t) => {
  const { tmp, cli, run, draft, env } = fixture(t);
  env.FAKE_CLAUDE_RECORD = join(tmp, 'seen');
  const flags = (role) =>
    JSON.parse(readFileSync(join(tmp, 'seen.' + role + '.json'), 'utf8')).args.filter(
      (arg, i, args) => /^--(model|effort)$/.test(arg) || /^--(model|effort)$/.test(args[i - 1]),
    );
  mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true });
  const own = { model: 'sonnet', effortLevel: 'medium' };
  writeFileSync(join(env.CLAUDE_CONFIG_DIR, 'settings.json'), JSON.stringify(own));
  cli('go', draft('--route', 'delegated').id);
  assert.deepEqual(flags('worker'), []);
  // A sealed session reads no settings: it is told.
  cli('tune', '--agents', 'sealed');
  // The base already holds the answer: only how it starts matters here.
  run('go', draft('--route', 'delegated').id);
  assert.deepEqual(flags('worker'), ['--model', 'sonnet', '--effort', 'medium']);
});
test('A longer conversation window leaves agent limits and explicit overrides intact', (t) => {
  const { cli, run, env } = fixture(t);
  const window = () => JSON.parse(run('--dry-run').stdout).window;
  const start = () => JSON.parse(run('--fresh').stdout);
  delete env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
  assert.equal(window(), '300000');
  // Past 100,000 tokens Haiku costs five times as much.
  const of = (n) => ({ autoCompactWindow: n });
  assert.deepEqual(start().windows, [300000, { 'claude-haiku-5-5': of(130000) }]);
  assert.equal(start().window, undefined);
  // The person's own windows stay, up to the usual one.
  mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true });
  const own = { 'claude-opus-5-6': { ...of(250000), effortLevel: 'high' }, sonnet: of(900000) };
  const settings = { autoCompactWindow: 280000, modelSettings: own };
  writeFileSync(join(env.CLAUDE_CONFIG_DIR, 'settings.json'), JSON.stringify(settings));
  assert.equal(window(), '280000');
  assert.deepEqual(start().windows, [
    280000,
    { 'claude-haiku-5-5': of(130000), 'claude-opus-5-6': of(250000), sonnet: of(300000) },
  ]);
  // Haiku keeps its limit, "auto" is not the window of the others, and Claude
  // Code ignores a window below 100,000.
  const mixed = {
    'claude-haiku-5-5': of(1000000),
    'claude-opus-5-6': of('auto'),
    'claude-sonnet-5-6': of(50000),
  };
  writeFileSync(
    join(env.CLAUDE_CONFIG_DIR, 'settings.json'),
    JSON.stringify({ autoCompactWindow: 150000, model: 'haiku', modelSettings: mixed }),
  );
  assert.deepEqual(start().windows, [
    150000,
    { 'claude-haiku-5-5': of(130000), 'claude-opus-5-6': of(300000) },
  ]);
  // The preview tells the one of the model it names, then those of the others.
  assert.equal(window(), '130000');
  const other = JSON.parse(run('--dry-run', '--model', 'opus').stdout);
  assert.deepEqual(
    [other.window, other.windows],
    ['300000', { 'claude-haiku-5-5': 130000, 'claude-opus-5-6': 300000 }],
  );
  // Typed, the usual number is a choice too, until it is left to Relais again.
  cli('tune', '--lead-window', '300000');
  assert.deepEqual([start().window, start().windows], ['300000', [null, null]]);
  assert.equal(cli('tune', '--lead-window', 'default').leadWindow, null);
  assert.equal(window(), '130000');
  assert.equal(cli('tune', '--review-lines', '100').reviewLines, 100);
  assert.equal(cli('tune', '--review-lines', 'default').reviewLines, null);
  cli('tune', '--lead-window', '320000');
  assert.equal(window(), '320000');
  cli('init', '--project', 'demo', '--lead-window', '280000');
  assert.equal(window(), '280000');
  assert.equal(start().window, '280000');
  assert.deepEqual(start().windows, [null, null]);
  env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = '190000';
  assert.equal(window(), '190000');
});

test('Local topics · notes, history and selected resumes stay separate', (t) => {
  const { run, cli, env, cwd } = fixture(t);
  const topic = 'Deadlines';
  const note = 'Keep the UTC date and validate the calendar.';
  assert.deepEqual(cli('topics'), []);
  assert.match(run('-c', '--name', topic).stderr, /No Relais session/);
  assert.equal(cli('topics', topic, '--save', note).note, note);
  assert.equal(cli('topics')[0].hasNote, true);
  const series = JSON.parse(run('--name', topic, '--fresh').stdout);
  assert.ok(series.context.includes(note));
  assert.ok(!series.args.join(' ').includes(note));
  const first = cli('topics', topic).latest;
  assert.match(run('--name', topic, '-c').stderr, /unavailable/);
  const conf = join(env.CLAUDE_CONFIG_DIR, 'projects', 'example');
  mkdirSync(conf, { recursive: true });
  writeFileSync(join(conf, first + '.jsonl'), '');
  const preview = JSON.parse(run('--name', topic, '-c', '--dry-run').stdout);
  assert.equal(preview.needsChoice, true);
  assert.equal(preview.hasNote, true);
  assert.equal(run('--name', topic, '--fresh').status, 0);
  assert.equal(cli('topics', topic).sessions.length, 2);
  assert.notEqual(cli('topics', topic).latest, first);
  const other = run('--name', 'Other', '--from-session', first);
  assert.notEqual(other.status, 0);
  const chosen = JSON.parse(run('--name', topic, '--from-session', first).stdout).args;
  assert.equal(chosen[chosen.indexOf('--resume') + 1], first);
  assert.ok(!chosen.includes('--from-session'));
  assert.equal(cli('topics', topic).latest, first);
  const missing = spawnSync(bin, ['--name', topic, '--fresh'], {
    cwd,
    env: { ...env, RELAIS_CLAUDE: join(cwd, 'missing-claude') },
    encoding: 'utf8',
  });
  assert.notEqual(missing.status, 0);
  assert.equal(cli('topics', topic).latest, first);
  assert.equal(cli('topics', topic).sessions.length, 2);
  const elsewhere = spawnSync(bin, ['topics', '--json'], {
    cwd: resolve(cwd, '..'),
    env,
    encoding: 'utf8',
  });
  assert.deepEqual(JSON.parse(elsewhere.stdout), []);
  const text = spawnSync(bin, ['topics', topic, '--stdin', '--json'], {
    cwd,
    env,
    input: 'Updated decision',
    encoding: 'utf8',
  });
  assert.equal(JSON.parse(text.stdout).note, 'Updated decision');
  assert.notEqual(run('topics', topic, '--save', 'ligne\n'.repeat(61)).status, 0);
});
test('A window that is cleared or branched is taken up in its last session', (t) => {
  const { run, cli, cwd, dir } = fixture(t);
  writeFileSync(join(cwd, 'moves.txt'), 'clear fork');
  const { moves } = JSON.parse(run('--name', 'Desk').stdout);
  assert.equal(new Set(moves).size, 3);
  const { latest, sessions } = cli('topics', 'Desk');
  assert.equal(latest, moves[2]);
  assert.deepEqual(sessions.map((s) => s.session).sort(), [...moves].sort());
  // Each session is paid for once, under its own name.
  const topics = join(dir, 'profiles', 'local', 'topics');
  const files = readdirSync(topics, { recursive: true });
  const usage = files.find((f) => f.endsWith('usage.jsonl'));
  const rows = readFileSync(join(topics, usage), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(
    rows.map((r) => [r.session, r.usage.requests]),
    moves.map((id) => [id, 1]),
  );
  assert.ok(!files.some((f) => /\.(?:lock|session)$/.test(f)));
  rmSync(join(cwd, 'moves.txt'));
  const { args } = JSON.parse(run('--name', 'Desk', '-c').stdout);
  assert.equal(args[args.indexOf('--resume') + 1], moves[2]);
});
for (const kind of ['binary', 'pages'])
  test('A full review is bound to the SHA when the diff cannot fit · ' + kind, (t) => {
    const { cli, run } = fixture(t);
    cli('tune', '--flow', 'guided');
    const { worktree, id } = cli('quick', 'Value', '--scope', 'answer.cjs', '--manual');
    writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
    writeFileSync(
      join(worktree, 'unexpected'),
      kind === 'binary' ? Buffer.from([0, 2, 3]) : 'ligne\n'.repeat(10000),
    );
    assert.equal(cli('finish', id, 'Updated value').state, 'review');
    const pending = cli('review', id);
    assert.equal(pending.state, 'review');
    assert.equal(pending.point.kind, 'return');
    assert.match(pending.point.text, kind === 'binary' ? /binary/ : /chunks/);
    assert.equal(pending.evidence.review, undefined);
    assert.equal(cli('inbox').tickets[0].id, id);
    assert.notEqual(run('review', id).status, 0);
    assert.notEqual(
      run('review', id, '--manual', '--commit', 'a'.repeat(40), '--summary', 'Reviewed').status,
      0,
    );
    assert.notEqual(run('approve', id, '--commit', pending.evidence.sha).status, 0);
    if (kind === 'binary') {
      const refused = cli(
        'review',
        id,
        '--manual',
        '--commit',
        pending.evidence.sha,
        '--reason',
        'Unnecessary file',
      );
      assert.equal(refused.state, 'paused');
      assert.equal(refused.reviews, 1);
      // Corrected by hand, it needs no plan either: only its change called for
      // that review.
      cli('go', id, '--manual');
      rmSync(join(worktree, 'unexpected'));
      assert.equal(cli('finish', id, 'Updated value').state, 'review');
    } else {
      const accepted = cli(
        'review',
        id,
        '--manual',
        '--commit',
        pending.evidence.sha,
        '--summary',
        'Reviewed diff and additions',
      );
      assert.equal(accepted.state, 'approval');
      assert.equal(accepted.point.kind, 'delivery');
      assert.match(accepted.evidence.review, /Manual/);
      assert.equal(accepted.evidence.approval, undefined);
    }
    assert.equal(cli('runs', id).length, kind === 'binary' ? 0 : 1);
  });
