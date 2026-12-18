import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { cli, ROOT, tempDataFile } from './helpers.mjs';

test('the command line adds, lends and takes back', (t) => {
  const at = { data: tempDataFile(t), now: '2026-03-02' };
  assert.deepEqual(cli(['member', 'add', 'Ada'], at), { code: 0, out: 'M1 Ada', err: '' });
  assert.equal(
    cli(['tool', 'add', 'Claw hammer', '--category', 'hand'], at).out,
    'T1 Claw hammer (hand)',
  );
  assert.equal(cli(['tool', 'add', 'Drill', '--category', 'power'], at).out, 'T2 Drill (power)');
  assert.equal(cli(['borrow', 'M1', 'T1'], at).out, 'L1 due 2026-03-16');

  const shelf = cli(['tool', 'list', '--on-shelf'], at);
  assert.match(shelf.out, /^ID\s+NAME\s+CATEGORY\s+STATUS\nT2\s+Drill\s+power\s+on the shelf$/);
  // The former name of the flag still works; the help no longer shows it.
  assert.deepEqual(cli(['tool', 'list', '--available'], at), shelf);
  const help = cli(['help'], at).out;
  assert.match(help, /tool list \[--category <category>\] \[--on-shelf\]/);
  assert.doesNotMatch(help, /--available/);
  assert.match(
    cli(['loans', '--member', 'M1', '--open'], at).out,
    /L1\s+M1\s+T1\s+2026-03-02\s+2026-03-16\s+-/,
  );

  assert.equal(cli(['return', 'L1'], { ...at, now: '2026-03-09' }).out, 'L1 returned 2026-03-09');
  assert.equal(cli(['loans', '--open'], at).out, '(none)');
});

test('--json prints what the API answers', (t) => {
  const at = { data: tempDataFile(t), now: '2026-03-02' };
  assert.deepEqual(JSON.parse(cli(['member', 'add', 'Ada', '--json'], at).out), {
    id: 'M1',
    name: 'Ada',
    joinedOn: '2026-03-02',
  });
  cli(['tool', 'add', 'Spade', '--category', 'garden'], at);
  const loan = JSON.parse(cli(['borrow', 'M1', 'T1', '--json'], at).out);
  assert.equal(loan.dueOn, '2026-03-16');
  assert.deepEqual(JSON.parse(cli(['loans', '--json'], at).out), [loan]);
  assert.deepEqual(JSON.parse(cli(['tool', 'list', '--category', 'garden', '--json'], at).out), [
    { id: 'T1', name: 'Spade', category: 'garden', available: false },
  ]);
});

test('the report counts what is out and lists what is due soon', (t) => {
  const at = { data: tempDataFile(t), now: '2026-03-02' };
  cli(['member', 'add', 'Ada'], at);
  cli(['tool', 'add', 'Spade', '--category', 'garden'], at);
  cli(['tool', 'add', 'Rake', '--category', 'garden'], at);
  cli(['borrow', 'M1', 'T1'], at);

  const early = JSON.parse(cli(['report', '--json'], { ...at, now: '2026-03-10' }).out);
  assert.deepEqual(early, {
    today: '2026-03-10',
    members: 1,
    tools: 2,
    onLoan: 1,
    overdue: 0,
    dueSoon: [],
  });

  const close = cli(['report'], { ...at, now: '2026-03-14' });
  assert.match(close.out, /^Toolshed report for Saturday 14 March 2026\n/);
  assert.match(close.out, /Tools: 2 \(1 on loan\)/);
  assert.match(close.out, /L1 {2}Spade, with Ada, due 2026-03-16/);

  const late = JSON.parse(cli(['report', '--json'], { ...at, now: '2026-03-20' }).out);
  assert.equal(late.overdue, 1);
  assert.deepEqual(late.dueSoon, []);
});

test('a refusal exits with 1 and names its code', (t) => {
  const at = { data: tempDataFile(t), now: '2026-03-02' };
  cli(['member', 'add', 'Ada'], at);
  const refused = cli(['borrow', 'M1', 'T7'], at);
  assert.equal(refused.code, 1);
  assert.equal(refused.out, '');
  assert.equal(refused.err, 'error: not_found: Tool T7 does not exist');
  assert.equal(cli(['tool', 'add', 'Kettle', '--category', 'kitchen'], at).code, 1);
});

test('a wrong call exits with 2 and shows the help', (t) => {
  const at = { data: tempDataFile(t), now: '2026-03-02' };
  for (const args of [
    ['frobnicate'],
    ['member', 'add'],
    ['tool', 'list', '--colour', 'red'],
    ['borrow', 'M1'],
  ]) {
    const wrong = cli(args, at);
    assert.equal(wrong.code, 2, args.join(' '));
    assert.match(wrong.err, /usage: node src\/cli\.mjs/);
  }
});

test('the command line runs as a program', (t) => {
  const data = tempDataFile(t);
  const env = { ...process.env, TOOLSHED_NOW: '2026-03-02' };
  const options = { cwd: ROOT, env, encoding: 'utf8' };
  const added = spawnSync(
    process.execPath,
    ['src/cli.mjs', 'member', 'add', 'Ada', '--data', data],
    options,
  );
  assert.equal(added.status, 0);
  assert.equal(added.stdout, 'M1 Ada\n');
  const missing = spawnSync(process.execPath, ['src/cli.mjs', 'return', 'L4', '--data', data], options);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^error: not_found: /);
  const help = spawnSync(process.execPath, ['src/cli.mjs', 'help'], options);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /borrow <memberId> <toolId>/);
});
