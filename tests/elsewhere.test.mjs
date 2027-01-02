// What the agent of a ticket says that another project has to do becomes a
// proposed ticket there, or a note on the one that already deals with it and that
// nobody has begun.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bin, fixture } from './fixtures/native.mjs';

const WANTS = 'Read the new field amount on the price page (src/price.cjs). The API drops cost.';

// Two projects of the same person. The agent works in the first one, where each
// session changes something.
const two = (t, mode = 'tries', auto = true) => {
  const f = fixture(t, mode, auto);
  f.env.FAKE_CLAUDE_RECORD = join(f.tmp, 'seen');
  f.opening = () => JSON.parse(readFileSync(join(f.tmp, 'seen.worker.json'), 'utf8')).opening;
  // How the agent ends.
  f.says = (...lines) => f.ends({ summary: ['Calculation fixed', '', ...lines].join('\n') });
  f.ends = (result) => (f.env.FAKE_CLAUDE_NAMES = JSON.stringify(result));
  const there = join(f.tmp, 'website');
  f.git('clone', '-q', f.cwd, there);
  f.there = (...args) => {
    const options = { cwd: there, env: f.env, encoding: 'utf8' };
    return JSON.parse(execFileSync(bin, [...args, '--json'], options));
  };
  f.there('init', '--project', 'website', '--check', 'true', '--trusted', '--accept');
  f.all = (project) => f.cli('status', '--all', '--project', project).tickets;
  f.does = (title, ...args) =>
    f.cli('ticket', title, '--criteria', title, '--scope', 'answer.cjs', ...args, '--start');
  f.notes = (id) => {
    const { events } = f.cli('show', id);
    return events.filter(({ action }) => action === 'note').map(({ detail }) => detail);
  };
  return f;
};
const by = ({ id }) => `\n\nReported in ${id} (demo). Nobody has reviewed it.`;

test('What an agent says of another project becomes one proposed ticket there', (t) => {
  const f = two(t);
  f.says(
    `→ website: ${WANTS}`,
    '- **→ Website :** Say so in the help page:',
    '  - with an example',
    '→ Suite: 12 tests pass',
    '→ website: nothing to change',
    '→ website: No change is needed.',
    '→ demo: This is its own project',
  );
  const done = f.does('Return the amount');
  assert.equal(done.state, 'delivered');
  assert.match(
    f.opening(),
    /\nIf another project must change too, .*`→ PROJECT: .* once this is delivered\. Projects: website\.$/,
  );
  const made = f.all('website');
  const title = 'Read the new field amount on the price page (src/price.cjs) (+1)';
  assert.deepEqual(
    made.map(({ title, state, started }) => [title, state, started]),
    [[title, 'open', false]],
  );
  const wants = `- ${WANTS}\n- Say so in the help page: - with an example`;
  assert.equal(made[0].criteria, wants + by(done));
  const went = `Handed over to other projects: ${made[0].id} (website), proposed.`;
  assert.deepEqual(f.notes(done.id), [`${went} Left in its message: demo.`]);
  assert.equal(f.all('demo').length, 1);
});

test('A ticket that already deals with it gets a note instead, and only once', (t) => {
  const f = two(t);
  const known = f.there('ticket', 'Read the new field amount', '--criteria', 'On the price page');
  f.says(`→ website: ${WANTS}`);
  const [first, next] = ['Return the amount', 'Return it again'].map((title) => f.does(title));
  assert.deepEqual([first.state, next.state], ['delivered', 'delivered']);
  assert.deepEqual(f.notes(known.id), [WANTS + by(first)]);
  for (const { id } of [first, next])
    assert.deepEqual(f.notes(id), [`Handed over to other projects: ${known.id} (website), noted.`]);
  assert.equal(f.all('website').length, 1);
});

for (const [state, ...begins] of [
  ['working', ['go', '--manual']],
  ['paused', ['go', '--manual'], ['stop']],
  ['approval', ['go']],
])
  test(`Work that has begun hears nothing, and another ticket is proposed · ${state}`, (t) => {
    const f = two(t);
    const title = 'Read the new field amount';
    const { id } = f.there('ticket', title, '--criteria', 'Done', '--scope', 'answer.cjs');
    for (const [command, ...options] of begins) f.there(command, id, ...options);
    f.says(`→ website: ${WANTS}`, `→ ${id}: The cart too`);
    const done = f.does('Return the amount');
    assert.deepEqual(f.notes(id), []);
    const [known, made, ...rest] = f.all('website').sort((a, b) => a.created - b.created);
    assert.deepEqual([known.id, known.state, rest], [id, state, []]);
    const wants = `- ${WANTS} (see ${id})\n- The cart too (see ${id})`;
    assert.equal(made.criteria, wants + by(done));
    // Said again, it is there.
    f.does('Return it again');
    assert.equal(f.all('website').length, 2);
  });

test('A ticket named there gets the note, or another one is proposed once it is closed', (t) => {
  const f = two(t);
  const [open, closed] = ['First', 'Second'].map(
    (title) => f.there('ticket', title, '--criteria', 'Done').id,
  );
  f.there('retire', closed);
  f.says(
    `→ ${open}: It waits for the new field`,
    `-> ${closed} (website): Its link changes too`,
    '→ R-0123456789: Nobody knows this one',
  );
  const done = f.does('Return the amount');
  assert.deepEqual(f.notes(open), ['It waits for the new field' + by(done)]);
  assert.deepEqual(f.notes(closed), []);
  const made = f.all('website').filter(({ id }) => ![open, closed].includes(id));
  assert.deepEqual(
    made.map(({ title, criteria }) => [title, criteria]),
    [['Its link changes too', `Its link changes too (see ${closed})` + by(done)]],
  );
  const went = `${open} (website), noted · ${made[0].id} (website), proposed`;
  assert.deepEqual(f.notes(done.id), [
    `Handed over to other projects: ${went}. Left in its message: R-0123456789.`,
  ]);
});

test('Nothing is handed over before the delivery, nor for work that is given up', (t) => {
  const f = two(t, 'tries', false);
  f.says(`→ website: ${WANTS}`);
  const [kept, dropped] = ['Return the amount', 'Return it again'].map((title) => f.does(title));
  assert.deepEqual([kept.state, dropped.state], ['approval', 'approval']);
  f.cli('retire', dropped.id);
  assert.deepEqual(f.all('website'), []);
  f.cli('approve', kept.id, '--commit', kept.evidence.sha);
  assert.equal(f.cli('land', kept.id).state, 'delivered');
  assert.equal(f.all('website').length, 1);
});

test('A session that changes nothing hands over as it ends, and its next message adds nothing', (t) => {
  const f = two(t, 'idle');
  f.says(`→ website: ${WANTS}`);
  const idle = f.does('Return the amount');
  assert.equal(idle.state, 'waiting');
  const [made, ...rest] = f.all('website');
  assert.deepEqual(rest, []);
  const went = `Handed over to other projects: ${made.id} (website), proposed.`;
  assert.ok(idle.point.text.endsWith('\n\n' + went), idle.point.text);
  // Closed there since. The same point, said again, is not proposed twice.
  f.there('retire', made.id);
  const [, tree] = f.git('worktree', 'list', '--porcelain').match(/^worktree (.*\/trees\/.*)$/m);
  writeFileSync(join(tree, 'mode.txt'), 'tries');
  assert.equal(f.cli('answer', idle.id, '1', '--start').state, 'delivered');
  assert.deepEqual(f.notes(idle.id), [went]);
  assert.equal(f.all('website').length, 1);
});

test('A report hands over as it is given', (t) => {
  const f = two(t, 'report');
  f.ends({ report: '# Found\n\nThe help page is wrong.\n\n→ website: Correct the help page' });
  const report = f.does('Compare both', '--proof', 'report');
  assert.match(f.opening(), /end your report with one line .* Relais hands it over\. Projects:/);
  const [made, ...rest] = f.all('website');
  assert.deepEqual(rest, []);
  assert.equal(made.criteria, 'Correct the help page' + by(report));
  // What Relais writes there is no word for the session to read.
  assert.equal(f.cli('runs', report.id).length, 1);
  assert.deepEqual(f.notes(report.id), [
    `Handed over to other projects: ${made.id} (website), proposed.`,
  ]);
});

// What an agent is told once its work goes back to it.
const STANDS =
  'Once done, write your closing message in full again: only your last message is kept. ' +
  'What you told another project still stands, unless you now write `→ PROJECT: nothing to change`.';
for (const [what, now, ...wants] of [
  ['still stands once its work goes back to it', 'Fixed again', WANTS],
  ['is withdrawn when it says so', 'Fixed again\n\n→ website: nothing to change'],
])
  test(`What an agent said of another project ${what}`, (t) => {
    const f = two(t, 'tries', false);
    f.ends([{ summary: `Calculation fixed\n\n→ website: ${WANTS}` }, { summary: now }]);
    const { id } = f.does('Return the amount');
    f.cli('correct', id, 'Say why');
    const { state, evidence } = f.cli('go', id);
    assert.equal(state, 'approval');
    assert.equal(f.opening(), `Say why\n\n${STANDS}`);
    f.cli('approve', id, '--commit', evidence.sha);
    assert.equal(f.cli('land', id).state, 'delivered');
    assert.deepEqual(
      f.all('website').map(({ criteria }) => criteria),
      wants.map((text) => text + by({ id })),
    );
  });

test('The next ticket on the same subject is not told what went to another project', (t) => {
  const f = two(t);
  f.says(`→ website: ${WANTS}`, '→ Suite: 12 tests pass');
  const first = f.does('Return the amount', '--topic', 'The amount');
  f.does('Return it again', '--topic', 'The amount');
  assert.ok(f.opening().includes(`${first.id} · Return the amount`));
  assert.ok(f.opening().includes('Calculation fixed'));
  assert.ok(!f.opening().includes('the price page'));
  // Any other arrow is for whoever goes on.
  assert.ok(f.opening().includes('→ Suite: 12 tests pass'));
});

test('The steps of a bundle hand over together, once the last one is delivered', (t) => {
  const f = two(t, 'series');
  f.says(`→ website: ${WANTS}`);
  const file = join(f.cwd, 'bundle.json');
  const tasks = [
    { title: 'Calculation', criteria: 'Return 42', scope: ['answer.cjs'] },
    { title: 'Note', criteria: 'Write 42', scope: ['notes.txt'] },
  ];
  writeFileSync(file, JSON.stringify({ topic: 'The answer', design: 'Both together', tasks }));
  const { tickets } = f.cli('bundle', file, '--start');
  assert.deepEqual(
    tickets.map(({ state }) => state),
    ['delivered', 'delivered'],
  );
  const [made, ...rest] = f.all('website');
  assert.deepEqual(rest, []);
  assert.deepEqual(
    tickets.map(({ id }) => f.notes(id)),
    [[], [`Handed over to other projects: ${made.id} (website), proposed.`]],
  );
});

test('On the guided path, a finding for another project goes there', (t) => {
  const f = two(t, 'normal');
  f.cli('init', '--project', 'demo', '--flow', 'guided');
  const own = ['The notification omits the deadline.', '→ README.md: Its example is out of date'];
  const theirs = `→ website: ${WANTS.replace('. ', '.\n')}`;
  f.ends({ summary: 'Calculation fixed', findings: [theirs, ...own] });
  const done = f.does('Return the amount', '--route', 'delegated');
  assert.equal(done.state, 'delivered');
  assert.match(f.opening(), /Begin a finding that another project must act on with `→ PROJECT: `/);
  assert.deepEqual(done.findings, own);
  assert.equal(done.evidence.summary, `Calculation fixed\n\n→ website: ${WANTS}`);
  assert.deepEqual(
    f.all('website').map(({ criteria }) => criteria),
    [WANTS + by(done)],
  );
});

test('What it had found for another project stands once its review sends the work back', (t) => {
  const f = two(t, 'reject-once');
  f.cli('init', '--project', 'demo', '--flow', 'guided', '--review', 'always');
  const first = { summary: 'Calculation fixed', findings: [`→ website: ${WANTS}`] };
  f.ends([first, { summary: 'Fixed again' }]);
  // A person reads its plan, then what its review has let through.
  const { id } = f.does('Return the amount', '--route', 'delegated');
  const { evidence } = f.cli('approve', id, '--start');
  f.cli('approve', id, '--commit', evidence.sha);
  const done = f.cli('land', id);
  assert.equal(done.state, 'delivered', JSON.stringify(done.point));
  assert.equal(done.evidence.summary, `Fixed again\n\n→ website: ${WANTS}`);
  assert.deepEqual(
    f.all('website').map(({ criteria }) => criteria),
    [WANTS + by(done)],
  );
});

test('A project of another workspace is neither told about nor given anything', (t) => {
  const f = two(t);
  f.cli('admin', 'update-project', 'website', '--space', 'Private');
  f.says(`→ website: ${WANTS}`);
  const done = f.does('Return the amount');
  assert.equal(done.state, 'delivered');
  assert.ok(!f.opening().includes('another project'));
  assert.deepEqual(f.all('website'), []);
  assert.deepEqual(f.notes(done.id), ['Left in its message: website.']);
});
