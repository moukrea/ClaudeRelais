// The default path: Claude Code gets the ticket as a person would have typed
// it, and everything around it runs without a model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { bin, fixture, until } from './fixtures/native.mjs';

const recorded = (t, ...args) => {
  const f = fixture(t, ...args);
  f.env.FAKE_CLAUDE_RECORD = join(f.tmp, 'seen');
  f.seen = (role = 'worker') => JSON.parse(readFileSync(join(f.tmp, `seen.${role}.json`), 'utf8'));
  f.roles = (id) => f.cli('runs', id).map((r) => r.role);
  f.commit = (message) => {
    f.git('add', '.');
    f.git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', message);
  };
  return f;
};

test('The session gets the ticket and nothing on how to work', (t) => {
  const { cwd, run, draft, seen, roles } = recorded(t);
  const ticket = draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.deepEqual(roles(ticket.id), ['worker']);
  assert.equal(ticket.plan, undefined);
  assert.equal(ticket.evidence.summary, 'Calculation fixed');
  assert.deepEqual(ticket.evidence.assumptions, []);
  const { opening, args, agents, source } = seen();
  assert.ok(opening.startsWith('Expected result\n\nReturn 42\n\nExpected in: answer.cjs\n'));
  // Neither excerpts of files, nor a tool of Relais, nor fields to fill in.
  for (const extra of ['module.exports', 'mcp__relais', '"plan"', '"summary"', 'begun in this folder'])
    assert.ok(!opening.includes(extra), extra);
  assert.ok(opening.length < 1700, 'opening message of ' + opening.length);
  assert.ok(!args.includes('--mcp-config'));
  // The guards that stop a push or a write in the main checkout stay.
  assert.equal(agents, 'open');
  assert.equal(source, cwd);
  assert.deepEqual(ticket.costs, { worker: { requests: 1, usd: ticket.usage.usd } });
  assert.match(run('show', ticket.id).stdout, /Work · 1 request/);
});

test('The scope is a hint and an edited test is no alarm: a small delivery lands on its checks', (t) => {
  const f = recorded(t, 'spread');
  writeFileSync(join(f.cwd, 'answer.test.cjs'), "require('assert').ok(require('./answer.cjs'))\n");
  f.commit('An existing test');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.deepEqual(ticket.evidence.files, ['answer.cjs', 'answer.test.cjs', 'other.txt']);
  assert.deepEqual([ticket.risk, f.roles(ticket.id)], ['low', ['worker']]);
});

test('A sensitive path the scope only names calls no review', (t) => {
  const { cli, roles } = recorded(t);
  const spec = ['--criteria', 'Return 42', '--scope', 'answer.cjs,migrations'];
  const ticket = cli('ticket', 'Expected result', ...spec, '--start');
  assert.deepEqual([ticket.state, ticket.risk], ['delivered', 'low']);
  assert.deepEqual(roles(ticket.id), ['worker']);
});

test('A ticket without a scope starts like any other', (t) => {
  const { cli, roles } = recorded(t);
  const ticket = cli('ticket', 'Expected result', '--criteria', 'Return 42', '--start');
  assert.deepEqual([ticket.state, ticket.risk], ['delivered', 'low']);
  assert.deepEqual(roles(ticket.id), ['worker']);
});

test('A change of an ordinary size lands on its checks', (t) => {
  const { draft, roles } = recorded(t, 'big');
  // 220 lines: under the usual limit.
  const small = draft('--start');
  assert.deepEqual([small.state, roles(small.id)], ['delivered', ['worker']]);
});
test('A change above the limit of lines is reviewed, unless the project wants none', (t) => {
  const { cli, draft, roles } = recorded(t, 'big');
  cli('init', '--project', 'demo', '--review-lines', '100', '--review', 'never');
  const unread = draft('--start');
  assert.deepEqual([unread.state, roles(unread.id)], ['delivered', ['worker']]);
});
test('A tool left out comes back for a ticket that needs it, or for a project', (t) => {
  const { cli, draft, seen } = recorded(t);
  const out = () => seen().args[seen().args.indexOf('--disallowedTools') + 1].split(',');
  draft('--start');
  assert.ok(out().includes('Artifact') && out().includes('Workflow'));
  draft('--design', 'Show the result in an artifact.', '--start');
  assert.ok(!out().includes('Artifact') && out().includes('Workflow'));
  cli('init', '--project', 'demo', '--tools', 'Workflow');
  draft('--start');
  assert.ok(out().includes('Artifact') && !out().includes('Workflow'));
  cli('tune', '--tools', '*');
  cli('init', '--project', 'demo', '--tools', '*');
  draft('--start');
  assert.ok(!seen().args.includes('--disallowedTools'));
});
test('A change above the limit of lines is reviewed by default', (t) => {
  const { cli, draft, roles } = recorded(t, 'big');
  cli('init', '--project', 'demo', '--review-lines', '100');
  const read = draft('--start');
  assert.deepEqual([read.state, roles(read.id)], ['approval', ['worker', 'review']]);
});

test('A reviewer gets the request, the closing message and the change', (t) => {
  const { cli, draft, seen, roles } = recorded(t);
  cli('init', '--project', 'demo', '--review', 'always');
  const read = draft('--start');
  assert.equal(read.state, 'approval');
  assert.equal(read.evidence.review, 'No defects found');
  assert.deepEqual(roles(read.id), ['worker', 'review']);
  const { opening, args } = seen('review');
  for (const part of ['Return 42', 'Calculation fixed', '-module.exports = 40', '+module.exports = 42'])
    assert.ok(opening.includes(part), part);
  assert.ok(!args.includes('--mcp-config'));
  // Reading is all it does: it does not pay for the rest.
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Grep,Glob,Bash');
  assert.ok(args.includes('--disable-slash-commands') && !args.includes('--disallowedTools'));
  assert.equal(cli('show', read.id).ticket.costs.review.requests, 1);
});

test('A change too long for the first message is read from a file', (t) => {
  const { cli, draft, seen } = recorded(t, 'big');
  cli('init', '--project', 'demo', '--review', 'always');
  // The change alone fits. With a long request, both do not.
  const ticket = draft('--start', '--design', 'Keep the rounding. '.repeat(100));
  assert.equal(ticket.state, 'approval');
  const { opening, args } = seen('review');
  const [, file, lines] = /The change is in (.+?change\.diff) \((\d+) lines\)/.exec(opening);
  assert.match(readFileSync(file, 'utf8'), /\+module\.exports = 42/);
  // It lies outside the folder of the session, which would ask before reading it.
  const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
  const { permissions, bashOutputMaxChars, autoCompactWindow, modelSettings } = settings;
  assert.ok(permissions.allow.includes(`Read(/${file})`), permissions.allow.join());
  // One read is enough: every line, in parts that a command prints whole.
  assert.ok(opening.includes(`sed -n 1,${lines}p.`), opening);
  assert.equal(bashOutputMaxChars, 30000);
  // An agent sums up sooner than the conversation, and Haiku before its price rises.
  assert.equal(autoCompactWindow, 250000);
  assert.equal(modelSettings['claude-haiku-5-5'].autoCompactWindow, 130000);
});

test('A reviewer is told which generated files changed, without their content', (t) => {
  const { cwd, commit, cli, draft, seen } = recorded(t, 'long-docs');
  writeFileSync(join(cwd, '.gitattributes'), 'bundle.cjs linguist-generated\n');
  commit('Generated files');
  cli('init', '--project', 'demo', '--review', 'always');
  assert.equal(draft('--start').state, 'approval');
  const { opening } = seen('review');
  assert.match(opening, /Generated files changed too and are left out: bundle\.cjs\./);
  const change = readFileSync(/The change is in (.+?change\.diff) /.exec(opening)[1], 'utf8');
  assert.ok(change.includes('b/GUIDE.md') && !change.includes('b/bundle.cjs'));
});

test('A change too long for a guided reviewer says what reading it would take', (t) => {
  const { cli, draft, roles } = recorded(t, 'huge-build');
  cli('init', '--project', 'demo', '--flow', 'guided', '--review', 'always');
  const { id, state, point } = draft('--start');
  assert.deepEqual([state, point.kind, roles(id)], ['review', 'return', ['worker']]);
  const said = /budget: at least (\d+) requests needed, 15 allowed by init --review-turns\./;
  const needed = +said.exec(point.text)?.[1];
  // One less is refused at once. With as many, all of it is read.
  for (const turns of [needed - 1, needed]) {
    cli('init', '--project', 'demo', '--review-turns', String(turns));
    assert.equal(cli('recheck', id).state, 'review');
    const { state, point } = cli('review', id);
    const ends = turns < needed ? ['review', 'return'] : ['approval', 'delivery'];
    assert.deepEqual([state, point.kind], ends, turns + ' of ' + needed + ' · ' + point.text);
  }
  assert.deepEqual(roles(id), ['worker', 'review']);
});

test('On the guided path too, generated files are only named to the reviewer', (t) => {
  const { cwd, commit, cli, draft, seen } = recorded(t, 'huge-build');
  writeFileSync(join(cwd, '.gitattributes'), 'bundle.cjs linguist-generated\n');
  commit('Generated files');
  cli('init', '--project', 'demo', '--flow', 'guided', '--review', 'always');
  const { state, point } = draft('--start');
  assert.deepEqual([state, point.kind], ['approval', 'delivery'], point.text);
  const { opening } = seen('review');
  assert.match(opening, /left out of the diff: bundle\.cjs\./);
  assert.ok(opening.includes('+module.exports = 42') && !opening.includes('One more line'), opening);
});

test('A guided reviewer is told which generated files are binary', (t) => {
  const { cli, draft, seen } = recorded(t, 'binary');
  cli(
    'init',
    '--project',
    'demo',
    '--flow',
    'guided',
    '--review',
    'always',
    '--generated',
    'sample.bin',
  );
  const { state, point } = draft('--start');
  assert.deepEqual([state, point.kind], ['approval', 'delivery'], point.text);
  const said = /left out of the diff: sample\.bin\.\nBinary among them: sample\.bin\.\n/;
  assert.match(seen('review').opening, said);
});

for (const agents of ['open', 'sealed'])
  test('A guided reviewer gets a long lock file whole when it can run nothing · ' + agents, (t) => {
    const { cli, draft, seen } = recorded(t, 'locks');
    cli('init', '--project', 'demo', '--flow', 'guided', '--review', 'always', '--agents', agents);
    const ticket = draft('--start');
    assert.equal(ticket.state, 'approval', JSON.stringify(ticket.point));
    const { opening } = seen('review');
    const handed = /The ticket is in the file (.+?)\. Read it whole/.exec(opening);
    const told = opening + (handed ? readFileSync(handed[1], 'utf8') : '');
    assert.equal(told.includes('{"line": 1}'), agents === 'sealed');
    assert.equal(/too long for the diff.+: package-lock\.json\./.test(told), agents === 'open');
    assert.match(told, /left out of the diff: bundle\.min\.js\./);
  });

test('A reviewer is shown the sensitive files, or told how to read a long one', (t) => {
  const { draft, seen } = recorded(t, 'locks');
  assert.equal(draft('--start').state, 'approval');
  const { opening } = seen('review');
  assert.match(opening, /read them first: package-lock\.json, vendor\/auth\/login\.js\./);
  assert.ok(opening.includes('+module.exports = () => true'), opening);
  assert.ok(!opening.includes('{"line": 1}'), opening);
  assert.match(opening, /are left out: bundle\.min\.js\. /);
  assert.match(opening, /with `git diff [0-9a-f]{40} HEAD -- <file>`: package-lock\.json\./);
});

test('A sensitive path is reviewed, then waits for the person', (t) => {
  const { cli, draft, roles } = recorded(t);
  cli('init', '--project', 'demo', '--sensitive', 'answer.cjs');
  const ticket = draft('--start');
  assert.deepEqual([ticket.state, ticket.point.kind, ticket.risk], ['approval', 'delivery', 'high']);
  assert.deepEqual(roles(ticket.id), ['worker', 'review']);
});

// Prints one line per failing test, as test runners do.
const suite = `const fs = require('fs');
const failed = ['an old defect'];
if (require('./answer.cjs') !== 42) failed.push('the answer is 42');
if (fs.existsSync('broken.txt') && fs.readFileSync('broken.txt', 'utf8') === 'yes\\n') failed.push('nothing else breaks');
for (const name of failed) console.log('\\u2716 ' + name + ' (' + Math.random().toFixed(3) + 'ms)');
console.log(failed.length + ' failed');
process.exit(failed.length ? 1 : 0);
`;
const red = (t, mode) => {
  const f = recorded(t, mode);
  writeFileSync(join(f.cwd, 'suite.cjs'), suite);
  f.commit('A suite with a failing test');
  f.cli('init', '--project', 'demo', '--check', 'node suite.cjs', '--regression', 'node suite.cjs');
  return f;
};

test('A test already failing on the base is noted and stops nothing', (t) => {
  const { run, draft, roles } = red(t, 'normal');
  const ticket = draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.deepEqual(ticket.evidence.known, ['an old defect']);
  assert.deepEqual(roles(ticket.id), ['worker']);
  assert.match(run('show', ticket.id).stdout, /Already failing before · an old defect/);
});

test('Only a new failure goes back to the session, which is resumed', (t) => {
  const { cli, draft, seen } = red(t, 'breaks');
  const ticket = draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.deepEqual(ticket.evidence.known, ['an old defect']);
  const runs = cli('runs', ticket.id);
  assert.deepEqual(
    runs.map((r) => [r.role, r.resume]),
    [
      ['worker', false],
      ['worker', true],
    ],
  );
  assert.equal(runs[0].session, runs[1].session);
  const { opening } = seen();
  assert.match(opening, /these fail with the change and not before it:\nnothing else breaks\n/);
  assert.ok(!opening.includes('an old defect'));
});

test('A word said while tests still run in the background is not the end', (t) => {
  const { draft, cli } = recorded(t, 'background');
  const ticket = draft('--start');
  assert.equal(ticket.state, 'delivered');
  assert.equal(ticket.evidence.summary, 'Calculation fixed');
  assert.deepEqual(
    cli('runs', ticket.id).map((r) => r.usage.requests),
    [2],
  );
});

test('A session that hangs is taken up again once, and one that works is not cut', (t) => {
  const { cli, draft, env, seen } = recorded(t, 'hang');
  env.RELAIS_TEST_QUIET_MS = '2500';
  const ticket = draft('--start');
  assert.equal(ticket.state, 'delivered');
  const runs = cli('runs', ticket.id);
  assert.deepEqual(
    runs.map((r) => [r.role, r.resume, r.ok]),
    [
      ['worker', false, false],
      ['worker', true, true],
    ],
  );
  assert.equal(runs[0].session, runs[1].session);
  assert.equal(seen().opening, 'Go on with this ticket from where you stopped.');
});

test('A session that hangs before it sends anything starts again under another id', (t) => {
  const { cli, draft, env } = recorded(t, 'hang-mute');
  env.RELAIS_TEST_QUIET_MS = '2500';
  const ticket = draft('--start');
  assert.equal(ticket.state, 'delivered');
  const [first, next] = cli('runs', ticket.id);
  assert.deepEqual([first.usage.requests, next.resume, next.ok], [0, false, true]);
  assert.notEqual(first.session, next.session);
});

// A suite of two files. Run whole it may say more than its files say alone.
const files = (f, whole) => {
  writeFileSync(
    join(f.cwd, 'play.cjs'),
    `const given = process.argv.slice(2);
console.log('played ' + (given.join(' ') || 'whole'));
const failed = [];
if (given.length ? given.includes('old.test.cjs') : true) failed.push(['old.test.cjs', 'an old defect']);
if (!given.length && ${whole}) failed.push(['answer.test.cjs', 'a nervous test']);
for (const [file, name] of failed) console.log('test at ' + file + ':1:1\\n\u2716 ' + name + ' (' + Math.random().toFixed(3) + 'ms)');
console.log('\u2139 fail ' + failed.length);
process.exit(failed.length ? 1 : 0);
`,
  );
  writeFileSync(join(f.cwd, 'old.test.cjs'), '');
  writeFileSync(join(f.cwd, 'answer.test.cjs'), '');
  f.commit('Two test files');
  const node = 'node play.cjs';
  f.cli('init', '--project', 'demo', '--check', node + ' {tests}', '--regression', node);
  f.played = () => {
    const jobs = join(f.tmp, 'State folder/profiles/local/jobs');
    return readdirSync(jobs, { recursive: true })
      .filter((name) => name.endsWith('.log'))
      .sort((a, b) => basename(a).localeCompare(basename(b)))
      .map((name) => /^played (.+)$/m.exec(readFileSync(join(jobs, name), 'utf8'))[1]);
  };
};

test('The tests a change touches run first, then the suite. A nervous test is told from a broken one', (t) => {
  const f = recorded(t, 'spread');
  files(f, 'true');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered', JSON.stringify(ticket.point));
  assert.deepEqual(ticket.evidence.gates, ['check', 'regression']);
  assert.deepEqual(ticket.evidence.known, ['a nervous test · unstable, passes alone', 'an old defect']);
  assert.deepEqual(f.roles(ticket.id), ['worker']);
  // The two files that fail are played again twice, then the base is asked.
  // The whole suite never runs there.
  const both = 'answer.test.cjs old.test.cjs';
  assert.deepEqual(f.played(), ['answer.test.cjs', 'whole', both, both, both]);
});

test('A change that touches no test goes straight to the suite', (t) => {
  const f = recorded(t);
  files(f, 'false');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered', JSON.stringify(ticket.point));
  assert.deepEqual(ticket.evidence.gates, ['regression']);
  assert.deepEqual(f.played(), ['whole', 'old.test.cjs', 'old.test.cjs']);
  // A check on touched files needs the suite behind it.
  assert.match(
    f.run('init', '--project', 'demo', '--regression', '').stderr,
    /regression command for the whole suite/,
  );
});

test('What tests read is not given to the check as a test to run', (t) => {
  const f = recorded(t, 'test-data');
  files(f, 'false');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered', JSON.stringify(ticket.point));
  assert.equal(ticket.evidence.files.length, 5);
  assert.deepEqual(f.played().slice(0, 2), ['test/answer.test.cjs', 'whole']);
});

test('Tests, documentation and generated files do not count towards a review', (t) => {
  const f = recorded(t, 'long-docs');
  writeFileSync(join(f.cwd, '.gitattributes'), 'bundle.cjs linguist-generated\n');
  f.commit('Generated files');
  const ticket = f.draft('--start');
  assert.deepEqual([ticket.state, f.roles(ticket.id)], ['delivered', ['worker']]);
  assert.equal(ticket.evidence.files.length, 4);
});

test('A session that changes nothing leaves the decision to the person', (t) => {
  const { draft, roles } = recorded(t, 'idle');
  const ticket = draft('--start');
  assert.deepEqual([ticket.state, ticket.point.kind], ['waiting', 'question']);
  assert.match(ticket.point.text, /without changing any file[^]+The answer is already right/);
  assert.deepEqual(roles(ticket.id), ['worker']);
});

test('An answered question resumes the session with the answer and the new notes, nothing more', (t) => {
  const { cli, draft, seen } = recorded(t, 'ask');
  const { id } = draft();
  const long = 'Keep the old rounding. ' + 'x'.repeat(2400) + ' End of the instruction.';
  cli('note', id, long);
  assert.equal(cli('go', id).point.kind, 'question');
  // The thread is quoted short and the file that holds it whole is named.
  const first = seen().opening;
  assert.ok(first.includes('Keep the old rounding.') && !first.includes('End of the instruction.'));
  assert.ok(readFileSync(/Its whole thread is in (\S.*)/.exec(first)[1], 'utf8').includes(long));
  cli('note', id, 'Use the constant of the config file');
  assert.equal(cli('answer', id, '1', '--start').state, 'delivered');
  const { opening, args } = seen();
  assert.ok(args.includes('--resume'));
  assert.equal(
    opening,
    'Choice forty-two\n\nAdded to the ticket since you last read it:\nUse the constant of the config file',
  );
});

test('A resumed session that compacts finds its ticket again, then what it was told last', (t) => {
  const { cli, draft, seen, cwd, env } = recorded(t, 'ask');
  const recall = (role) =>
    execFileSync(bin, ['__hook', 'work-compact'], {
      cwd,
      env: { ...env, RELAIS_CONTEXT: seen(role).context },
      input: '{}',
      encoding: 'utf8',
    });
  const { id } = draft('--start');
  assert.match(recall(), /Expected result\n\nReturn 42/);
  assert.equal(cli('answer', id, '1', '--start').state, 'delivered');
  assert.ok(seen().args.includes('--resume'));
  assert.match(recall(), /Expected result\n\nReturn 42[^]+Choice forty-two/);
});

test('A delivery leaves its closing message to the next ticket on the same subject', (t) => {
  const { cli, draft, seen } = recorded(t, 'series');
  const left = 'Left by the tickets done before';
  const first = draft('--start', '--topic', 'The answer');
  assert.equal(first.state, 'delivered');
  assert.ok(!seen().opening.includes(left));
  const next = (...args) => {
    cli('ticket', 'Write the note', '--criteria', 'Write 42', '--start', ...args);
    return seen().opening;
  };
  const told = next('--topic', 'The answer', '--scope', 'notes.txt');
  assert.ok(told.includes(left));
  const at = first.evidence.sha.slice(0, 12);
  assert.ok(
    told.includes(`${first.id} · Expected result (commit ${at})\nCalculation fixed\nFiles: answer.cjs`),
  );
});

test('A ticket on another subject is told nothing of the earlier ones, unless it shares their files', (t) => {
  const { cli, draft, seen } = recorded(t, 'series');
  const left = 'Left by the tickets done before';
  draft('--start', '--topic', 'The answer');
  const start = (scope) =>
    cli(
      'ticket',
      'Write a note',
      '--criteria',
      'Write it',
      '--scope',
      scope,
      '--topic',
      'Other',
      '--start',
    );
  start('notes.txt');
  assert.ok(!seen().opening.includes(left));
  // The fake session has nothing left to change there, so the ticket asks.
  start('answer.cjs');
  assert.ok(seen().opening.includes(left));
});

test('A delivery takes the name the session gave its own commit', (t) => {
  const { tmp, cli, git, draft, env } = recorded(t, 'normal', false);
  const bin = join(tmp, 'cli'),
    remote = join(tmp, 'origin.git');
  mkdirSync(bin);
  symlinkSync(resolve('tests/fixtures/forge.mjs'), join(bin, 'glab'));
  env.PATH = bin + ':' + env.PATH;
  env.RELAIS_FORGE_FILE = join(tmp, 'request.json');
  env.FAKE_CLAUDE_COMMIT = 'fix(answer): return 42';
  git('init', '--bare', '-q', remote);
  git('remote', 'add', 'origin', remote);
  cli('init', '--project', 'demo', '--delivery', 'gitlab');
  const ready = draft('--start');
  assert.equal(ready.point.kind, 'delivery');
  cli('approve', ready.id, '--commit', ready.evidence.sha);
  assert.equal(cli('land', ready.id).point.kind, 'forge');
  const sha = git('ls-remote', 'origin').split(/\s/)[0];
  assert.equal(git('log', '-1', '--format=%s', sha), 'fix(answer): return 42');
});

test('A sensitive path may be a pattern, and one that matches nothing is said', (t) => {
  const { cli, run, draft, roles } = recorded(t);
  const [row] = cli('init', '--project', 'demo', '--sensitive', '**/*.cjs');
  assert.equal(row.notice, undefined);
  const ticket = draft('--start');
  assert.deepEqual([ticket.state, roles(ticket.id)], ['approval', ['worker', 'review']]);
  const [late] = cli('init', '--project', 'demo', '--sensitive', '*.cjs,worker/**');
  assert.match(late.notice, /: worker\/\*\*$/);
  const refused = run('init', '--project', 'demo', '--sensitive', '/srv/worker');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /src\/\*\*\/auth/);
});

// A suite killed by its own runner prints failures and never their count.
// `state` says what each run does, in order: 'short', 'whole' or 'green'.
const stalling = (f, ...state) => {
  writeFileSync(join(f.cwd, '.gitignore'), 'runs\n');
  writeFileSync(
    join(f.cwd, 'play.cjs'),
    `const { appendFileSync, existsSync, readFileSync } = require('fs');
// Ignored by git: it lives with the checkout of the ticket.
appendFileSync('runs', '');
const given = process.argv.slice(2);
const state = ${JSON.stringify(state)};
let mode = 'alone';
if (!given.length) {
  mode = state[Math.min(readFileSync('runs', 'utf8').length, state.length - 1)];
  appendFileSync('runs', '.');
}
console.log('played ' + (given.join(' ') || mode));
const failed = [];
const say = (file, name) => failed.push('test at ' + file + ':1:1\\n\u2716 ' + name + ' (3ms)');
const plays = (file) => !given.length || given.includes(file);
if (plays('old.test.cjs')) say('old.test.cjs', 'an old defect');
if (mode === 'short') say('answer.test.cjs', 'starved by the machine');
if (plays('new.test.cjs') && existsSync('broken.txt') && readFileSync('broken.txt', 'utf8') === 'yes\\n')
  say('new.test.cjs', 'really broken');
if (mode !== 'green') failed.forEach((line) => console.log(line));
if (mode === 'short') {
  console.log('no output for 10 minutes, stopping');
  process.exit(1);
}
console.log('\u2139 fail ' + (mode === 'green' ? 0 : failed.length));
process.exit(mode !== 'green' && failed.length ? 1 : 0);
`,
  );
  for (const name of ['old', 'answer', 'new']) writeFileSync(join(f.cwd, name + '.test.cjs'), '');
  f.commit('A suite that stalls');
  f.cli(
    'init',
    '--project',
    'demo',
    '--check',
    'node play.cjs {tests}',
    '--regression',
    'node play.cjs',
  );
};

test('A suite that stops before its end is played again, without the session', (t) => {
  const f = recorded(t);
  stalling(f, 'short', 'whole');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered', JSON.stringify(ticket.point));
  assert.deepEqual(ticket.evidence.known, ['an old defect']);
  assert.deepEqual(f.roles(ticket.id), ['worker']);
});

test('A suite that never ends stops the ticket, and a recheck takes it up without a model', (t) => {
  const f = recorded(t, 'normal', false);
  f.env.RELAIS_TEST_RETRY_MS = '10';
  // Three tries, each of them played twice.
  stalling(f, ...Array(6).fill('short'), 'green');
  const out = f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.equal(out.status, 1);
  const [ticket] = f.cli('status').tickets;
  assert.deepEqual([ticket.state, ticket.point.kind], ['paused', 'machine']);
  assert.match(
    ticket.point.text,
    /^regression stops before its end.* Last line · no output for 10 minutes, stopping · Log: \/.*-regression\.log · tries: 3 · claude-relais recheck R-/,
  );
  assert.deepEqual(f.roles(ticket.id), ['worker']);
  f.cli('recheck', ticket.id);
  const after = f.cli('show', ticket.id).ticket;
  assert.deepEqual([after.state, after.evidence.summary], ['approval', 'Calculation fixed']);
  // No person holds it: if this run dies, its ticket is freed.
  assert.equal(after.claim.manual, undefined);
  assert.deepEqual(f.roles(ticket.id), ['worker']);
});

// Git gives out as the finished work is saved for its checks: the first time, or
// for as long as the file that says so is there.
const exhausted = (f, once) => {
  const [programs, stall] = ['bin', 'stall'].map((name) => join(f.tmp, name));
  const git = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  mkdirSync(programs);
  writeFileSync(stall, '');
  writeFileSync(
    join(programs, 'git'),
    `#!/bin/sh
case " $* " in *" add -A "*)
  if [ -e '${stall}' ] && grep -qs 'exports = 42' answer.cjs; then
    ${once ? `rm -f '${stall}'` : ':'}
    echo 'the disk stalled' >&2
    exit 1
  fi ;;
esac
exec '${git}' "$@"
`,
    { mode: 0o700 },
  );
  f.env.PATH = programs + ':' + f.env.PATH;
  return stall;
};
for (const [cut, prepare] of [
  ['during its checks', (f) => void stalling(f, ...Array(6).fill('short'), 'green')],
  ['before a commit could hold its work', (f) => exhausted(f)],
])
  test('What a person has done since is not handed in for an agent cut ' + cut, (t) => {
    const f = recorded(t);
    f.env.RELAIS_TEST_RETRY_MS = '10';
    const stall = prepare(f);
    assert.equal(f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start').status, 1);
    const [{ id }] = f.cli('status').tickets;
    if (stall) rmSync(stall);
    const { worktree } = f.cli('go', id, '--manual');
    writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42; // Half done\n');
    f.cli('check', id);
    f.cli('stop', id);
    assert.match(f.run('recheck', id).stderr, /Recheck requires/);
    assert.equal(f.cli('show', id).ticket.state, 'paused');
  });

// A check that says nothing of the work the first times, and leaves a file there then.
// Each play adds a line to another one that git ignores, which lives with the checkout
// of the ticket.
const silent = (f, times, silence, ...own) => {
  writeFileSync(join(f.cwd, '.gitignore'), 'plays\n');
  f.commit('What the checks count is ignored');
  const first = `[ $(wc -l < plays) -le ${times} ]`;
  const check = `echo x >> plays; if ${first}; then echo x > left.txt; ${silence}; fi`;
  f.cli('init', '--project', 'demo', '--check', check, '--regression', 'true', ...own);
  f.env.RELAIS_TEST_RETRY_MS = '10';
};
const HANGS = 'echo opening the page; sleep 60';
// The code by which a command asks for another time, whatever it has counted.
const AWAY = "echo '\u2139 fail 0'; echo no phone is plugged in; exit 75";
const actions = (f, id) => f.cli('show', id).events.map((event) => event.action);
// A ticket, what its start has printed and how it ended.
const played = (f) => {
  const { id } = f.cli('ticket', 'Answer', '--criteria', 'Return 42');
  const { status, stderr } = f.run('go', id);
  return { id, status, stderr, state: f.cli('show', id).ticket.state };
};
// The files of a commit, and those of what a ticket has delivered.
const holds = (f, sha) => f.git('ls-tree', '--name-only', sha).split('\n');
const delivers = (f, id) => holds(f, f.cli('show', id).ticket.evidence.sha);

test('A check that outlasts its limit says which one, the limit and where its log is', (t) => {
  const f = recorded(t);
  silent(f, 3, HANGS, '--timeout', '1');
  const out = f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.equal(out.status, 1);
  const [ticket] = f.cli('status').tickets;
  assert.deepEqual([ticket.state, ticket.point.kind], ['paused', 'machine']);
  assert.match(
    ticket.point.text,
    /^check was stopped at its limit of 1 s\. Last line · opening the page · Log: \/.*-check\.log · tries: 3 · claude-relais recheck R-/,
  );
  assert.deepEqual(f.roles(ticket.id), ['worker']);
  // The work was handed in: checked again as it stands, without a model.
  f.cli('recheck', ticket.id);
  assert.equal(f.cli('show', ticket.id).ticket.state, 'delivered');
  assert.deepEqual(f.roles(ticket.id), ['worker']);
  assert.ok(!delivers(f, ticket.id).includes('left.txt'));
});

for (const [how, silence, said, ...own] of [
  [
    'asks for another time',
    AWAY,
    /check could not answer \(exit 75\)\. Last line · no phone is plugged in · Log: \/.*-check\.log · tried again at \d/,
  ],
  [
    'outlasts its limit',
    HANGS,
    /check was stopped at its limit of 1 s\. .* · tried again at \d/,
    '--timeout',
    '1',
  ],
  [
    'is killed with its shell',
    'echo busy; kill -9 $$',
    /check stops before its end.* · tried again at \d/,
  ],
])
  test(`A check that ${how} is played again later, without a model and without a stop`, (t) => {
    const f = recorded(t);
    silent(f, 2, silence, ...own);
    const { id, status, stderr, state } = played(f);
    assert.deepEqual([status, state], [0, 'delivered'], stderr);
    assert.match(stderr, said);
    assert.deepEqual(f.roles(id), ['worker']);
    assert.ok(!actions(f, id).includes('incident'), String(actions(f, id)));
    // What it leaves there is no part of the work, and is not lost.
    assert.ok(!delivers(f, id).includes('left.txt'));
    const [, kept] = /taken out of it\. To see them: git show ([0-9a-f]{12})\n/.exec(stderr);
    assert.ok(holds(f, kept).includes('left.txt'));
  });

test('A check that names a failure has failed, whatever its exit code', (t) => {
  const f = recorded(t, 'breaks');
  const fails = `printf 'test at a.test.cjs:1:1\\n\u2716 really broken (3ms)\\n\u2139 fail 1\\n'; exit 75`;
  const check = `if grep -qs yes broken.txt; then ${fails}; fi`;
  f.cli('init', '--project', 'demo', '--check', check, '--regression', 'true');
  const ticket = f.draft('--start');
  assert.equal(ticket.state, 'delivered', JSON.stringify(ticket.point));
  assert.deepEqual(f.roles(ticket.id), ['worker', 'worker']);
  assert.match(f.seen().opening, /these fail with the change and not before it:\nreally broken\n/);
});

test('Work done by hand stays there when a check asks for another time', (t) => {
  const f = recorded(t);
  silent(f, 2, AWAY);
  const { id } = f.draft();
  const { worktree } = f.cli('go', id, '--manual');
  const clean = () => rmSync(join(worktree, 'left.txt'));
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  // Nobody else knows which of these files are theirs.
  const left = /\.log\nIn the worktree since then: left\.txt\. Remove what is not part/;
  assert.match(f.run('check', id).stderr, left);
  clean();
  const { status, stderr } = f.run('finish', id, 'The answer is 42');
  assert.equal(status, 1);
  assert.match(
    stderr,
    /check could not answer \(exit 75\)\. Last line · no phone is plugged in · Log: \/.*-check\.log$/m,
  );
  assert.equal(f.cli('show', id).ticket.state, 'working');
  assert.match(stderr, left);
  clean();
  assert.equal(f.cli('finish', id, 'The answer is 42').state, 'delivered');
});

test('A preparation that asks for another time is played again before any session', (t) => {
  const f = recorded(t);
  silent(f, 0, ':');
  const away = 'echo x > left.txt; echo no network; exit 75';
  const ready = `echo x >> plays; [ $(wc -l < plays) -gt 2 ] || { ${away}; }`;
  f.cli('init', '--project', 'demo', '--prepare', ready);
  const { id, status, stderr, state } = played(f);
  assert.deepEqual([status, state], [0, 'delivered'], stderr);
  assert.match(stderr, /prepare could not answer \(exit 75\)\. Last line · no network/);
  assert.deepEqual(f.roles(id), ['worker']);
  assert.ok(!actions(f, id).includes('incident'));
});

for (const [how, silence, said, ...own] of [
  ['has no answer', AWAY, /check could not answer \(exit 75\)\. .*\n.*\nThis says nothing of your/],
  // Its change may hold a loop.
  ['was cut', HANGS, /check was stopped at its limit .*\n.*\nYour change may be/, '--timeout', '1'],
])
  test(`On the guided path, a session told that its check ${how} leaves it to Relais`, (t) => {
    const f = recorded(t, 'checks');
    f.cli('tune', '--flow', 'guided');
    silent(f, 2, silence, ...own);
    const ticket = f.draft('--start');
    assert.equal(ticket.state, 'delivered', JSON.stringify(ticket.point));
    assert.deepEqual(f.roles(ticket.id), ['worker']);
    const told = readFileSync(f.env.FAKE_CLAUDE_RECORD + '.check', 'utf8');
    assert.match(told, said);
    assert.match(told, /\nIn the worktree since then: left\.txt\. Remove what is not part/);
  });

test('Whoever asks for a check again is told at once that it has no answer', (t) => {
  const f = recorded(t);
  silent(f, 4, HANGS, '--timeout', '1');
  f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  const [{ id }] = f.cli('status').tickets;
  // Long enough to be seen, if it were waited for.
  f.env.RELAIS_TEST_RETRY_MS = '60000';
  const { status, stderr } = f.run('recheck', id);
  assert.equal(status, 1);
  assert.match(stderr, /stopped at its limit of 1 s\. .*-check\.log · claude-relais recheck R-/);
  assert.equal(f.cli('show', id).ticket.state, 'paused');
  f.cli('recheck', id);
  assert.equal(f.cli('show', id).ticket.state, 'delivered');
  assert.deepEqual(f.roles(id), ['worker']);
});

// A preparation without an answer for as long as the file it returns is there.
const unprepared = (f, ...own) => {
  const away = join(f.tmp, 'away');
  const ready = `[ ! -e '${away}' ] || { echo no network; exit 75; }`;
  f.cli('init', '--project', 'demo', '--prepare', ready, '--trusted', '--accept', ...own);
  return away;
};
test('A start by hand that finds no answer says how to ask for it again', (t) => {
  const f = recorded(t);
  const away = unprepared(f);
  writeFileSync(away, '');
  const { id } = f.draft();
  const { status, stderr } = f.run('go', id, '--manual');
  assert.equal(status, 1);
  assert.match(stderr, / · claude-relais go R-[A-F0-9]{10} --manual$/m);
  rmSync(away);
  f.cli('go', id, '--manual');
  assert.equal(f.cli('show', id).ticket.state, 'working');
});

for (const [review, ...roles] of [
  ['never', 'worker'],
  ['always', 'worker', 'review'],
])
  test(`A finished work is paid for once, wherever the checks asked for again stop · ${review}`, (t) => {
    const f = recorded(t, 'normal', false);
    const away = unprepared(f, '--review', review);
    const { id } = f.draft('--start');
    // What lands meanwhile is taken in, then prepared again.
    writeFileSync(join(f.cwd, 'other.txt'), 'Theirs\n');
    f.commit('Theirs');
    writeFileSync(away, '');
    const { status, stderr } = f.run('recheck', id);
    assert.equal(status, 1);
    assert.match(stderr, /prepare could not answer \(exit 75\)\. .* · claude-relais recheck R-/);
    rmSync(away);
    // Nobody has said yes to it: a setting that came since does not do it for them.
    f.cli('init', '--project', 'demo', '--auto-land');
    f.cli('recheck', id);
    const { state, evidence } = f.cli('show', id).ticket;
    assert.deepEqual([state, evidence.summary], ['approval', 'Calculation fixed']);
    assert.deepEqual(f.roles(id), roles);
  });

test('What a person does by hand stays theirs once its checks are asked for again', (t) => {
  const f = recorded(t, 'normal', false);
  const { id } = f.draft();
  const { worktree } = f.cli('go', id, '--manual');
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  f.cli('finish', id, 'The answer is 42');
  f.cli('recheck', id);
  const { state, claim } = f.cli('show', id).ticket;
  assert.deepEqual([state, claim.manual], ['approval', true]);
});

test('A session that had finished when the machine stopped the job is not started again', (t) => {
  const f = recorded(t);
  exhausted(f, true);
  const out = f.run('ticket', 'Expected result', '--criteria', 'Return 42', '--start');
  assert.equal(out.status, 1);
  const [ticket] = f.cli('status').tickets;
  assert.deepEqual([ticket.state, ticket.point.kind], ['paused', 'machine']);
  assert.deepEqual(f.roles(ticket.id), ['worker']);
  // Resumed, the work goes straight to its checks.
  const after = f.cli('go', ticket.id);
  assert.deepEqual([after.state, after.evidence.summary], ['delivered', 'Calculation fixed']);
  assert.deepEqual(f.roles(ticket.id), ['worker']);
});

test('A new failure is found in a suite that never ends, and named first', (t) => {
  const f = recorded(t, 'breaks');
  f.env.RELAIS_TEST_RETRY_MS = '10';
  stalling(f, 'short');
  f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  const { opening } = f.seen();
  assert.match(
    opening,
    /regression \(1\) · these fail with the change and not before it:\nreally broken\n/,
  );
  assert.ok(!opening.includes('starved by the machine'));
  assert.match(opening, /does not come from your change, leave everything as it is/);
});

test('A session that changes nothing after a failed check is not asked again', (t) => {
  const f = red(t, 'stubborn');
  const out = f.run('ticket', 'Answer', '--criteria', 'Return 42', '--start');
  assert.equal(out.status, 1);
  const [ticket] = f.cli('status').tickets;
  assert.equal(ticket.state, 'paused');
  assert.match(ticket.point.text, /changed nothing after the failed check · This failure is not mine/);
  assert.deepEqual(f.roles(ticket.id), ['worker', 'worker']);
});

test('A person answers at length and with a picture, and the session opens both', (t) => {
  const { tmp, cli, run, draft, seen } = recorded(t, 'ask');
  const ticket = draft('--start');
  assert.equal(ticket.state, 'waiting');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  const picture = join(tmp, 'screen.png');
  writeFileSync(picture, png);
  const words = join(tmp, 'words.md');
  writeFileSync(words, 'Choice forty-two, like the picture. ' + 'Keep every accent. '.repeat(200));
  assert.match(run('answer', ticket.id, 'Yes', '--file', words).stderr, /Choose a text or --file/);
  assert.match(run('answer', ticket.id, 'Yes', '--image', words).stderr, /An image is a PNG/);
  cli('answer', ticket.id, '--file', words, '--image', picture);
  assert.match(
    run('show', ticket.id).stdout,
    /Attached · screen\.png · save them with claude-relais media/,
  );
  cli('go', ticket.id);
  const { opening } = seen();
  assert.match(
    opening,
    /Choice forty-two, like the picture\. (Keep every accent\. ){199}Keep every accent\./,
  );
  const file = /\nAttached image · (.+screen\.png)/.exec(opening)[1];
  assert.deepEqual(readFileSync(file), png);
  const { args } = seen();
  const { permissions } = JSON.parse(args[args.indexOf('--settings') + 1]);
  assert.ok(permissions.allow.includes(`Read(/${resolve(file, '..')}/**)`));
  assert.ok(run('media', ticket.id).stdout.includes('screen.png'));
});

test('A check that hangs can be seen and read before it ends', async (t) => {
  const f = recorded(t);
  const go = join(f.cwd, '..', 'go');
  const hang = `echo started; while [ ! -e '${go}' ]; do sleep 0.1; done`;
  f.cli('init', '--project', 'demo', '--check', hang, '--regression', 'true', '--trusted', '--accept');
  const { id, pid } = f.draft('--start', '--background');
  const running = () => existsSync(`/proc/${pid}/exe`);
  let log;
  try {
    log = await until(() => {
      const { check } = f.cli('show', id);
      return check?.name === 'check' && check.log;
    }, 'the check to start');
    await until(
      () => existsSync(log) && readFileSync(log, 'utf8') === 'started\n',
      'the first log line',
    );
    assert.ok(running());
    const active = f.run('show', id).stdout;
    assert.match(active, /Check running · check · 0 min/);
    assert.doesNotMatch(active, /Nothing written/);
    const before = new Date(Date.now() - 26 * 60000);
    utimesSync(log, before, before);
    assert.match(f.run('show', id).stdout, /Nothing written for 26 min · \/.*-check\.log/);
  } finally {
    // Delivery precedes the launcher's last writes to the temporary home.
    writeFileSync(go, '');
    await until(() => !running(), 'the background launcher to exit');
  }
  const done = f.cli('show', id);
  assert.equal(done.ticket.state, 'delivered');
  assert.equal(done.check, undefined);
  assert.ok(existsSync(log));
});
