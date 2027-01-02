// A linked project whose folder changes place goes on from the new one: its
// tickets keep their worktrees and their sessions. Only its own clone may take
// them over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fixture } from './fixtures/native.mjs';

const start = (t) => {
  const f = fixture(t, 'ask');
  // A ticket whose agent waits for an answer, in a worktree of its own.
  f.asked = (ticket = f.draft()) => {
    assert.equal(f.cli('go', ticket.id).point.kind, 'question');
    return ticket.id;
  };
  f.answer = (id) => f.cli('answer', id, '1', '--start');
  // One that a person does, which takes no agent.
  f.byHand = () => {
    const { id } = f.draft();
    f.cli('go', id, '--manual');
    return id;
  };
  f.says = (text, ...args) => {
    const { stderr } = f.run(...args);
    assert.ok(stderr.includes(text), `${args} · ${stderr}`);
  };
  f.links = join(f.dir, 'profiles', 'local', 'projects.json');
  return f;
};
// What a clone says when a part of the work of this project is not there.
const PARTLY =
  'This folder has some of the tickets of demo, not all. If it is its clone: claude-relais init --project demo. If it is a copy: claude-relais init --project NAME';
// Renames the folder of the project, and goes there.
const move = (f, name) => {
  const [old, cwd] = [f.cwd, join(f.tmp, name)];
  mkdirSync(dirname(cwd), { recursive: true });
  renameSync(old, cwd);
  f.cwd = cwd;
  return old;
};

test('A project goes on from the new folder of its clone, with its tickets', (t) => {
  const f = start(t);
  const id = f.asked();
  const next = f.draft('--topic', 'Next').id;
  f.cli('topics', 'Prices', '--save', 'Without tax');
  f.cli('profiles', 'pin');
  const old = move(f, 'Work/renamed shop');
  // Whoever comes there, or still names a ticket, hears where the project was.
  const hint = `demo was linked at ${old}, and is here now. To have its tickets follow: claude-relais init`;
  f.says(hint, 'go');
  assert.deepEqual([f.cli('doctor').notice, f.cli('where').hint], [hint, hint]);
  // Under another name, its tickets would stay behind.
  f.says(hint, 'init', '--project', 'renamed');
  const away = `demo is linked to ${old}, which is not there. If it has moved, run in its new folder: claude-relais init --project demo`;
  f.says(away, 'go', next);
  assert.ok(f.run('status', '--plan').stdout.includes(away));
  assert.equal(f.cli('show', next).ticket.state, 'open');
  const [row] = f.cli('init');
  assert.deepEqual([row.id, row.path, row.was], ['demo', f.cwd, old]);
  assert.equal(row.notice, 'Its tickets and its notes follow it to this folder.');
  const done = f.answer(id);
  assert.deepEqual([done.state, done.lastAnswer], ['delivered', 'Choice forty-two']);
  // One session did it, before the move and after.
  const runs = f.cli('runs', id).filter((r) => r.role === 'worker');
  assert.deepEqual(
    runs.map((r) => r.resume),
    [false, true],
  );
  assert.match(f.git('show', 'relais/demo/integration:answer.cjs'), /42/);
  assert.equal(f.cli('topics', 'Prices').note, 'Without tax');
  assert.equal(f.cli('profiles')[0].pinnedAt, f.cwd);
  // Once there, nothing more is to move.
  const [again] = f.cli('init');
  assert.deepEqual([again.id, again.was, again.notice], ['demo', undefined, undefined]);
});

test('A project whose tickets are all delivered is known by their branches', (t) => {
  const f = start(t);
  f.cli('admin', 'update-project', 'demo', '--approval', 'checks');
  const id = f.asked();
  assert.equal(f.answer(id).state, 'delivered');
  f.git('merge', '-q', '--ff-only', 'relais/demo/integration');
  const change = f.run('diff', id).stdout;
  assert.match(change, /42/);
  assert.equal(f.cli('tidy').removed.length, 1);
  const old = move(f, 'elsewhere');
  f.says('demo was linked at ' + old, 'go');
  assert.equal(f.cli('init')[0].was, old);
  assert.equal(f.run('diff', id).stdout, change);
});

test('A path corrected by hand leaves no ticket behind', (t) => {
  const f = start(t);
  f.cli('init', '--project', 'demo', '--prepare', `test -n '${f.cwd}/setup'`);
  const id = f.asked();
  f.cli('answer', id, '1');
  const old = move(f, 'elsewhere');
  writeFileSync(f.links, JSON.stringify({ demo: f.cwd }));
  f.says(`${id} was begun in a clone that is no longer at ${old}.`, 'go', id);
  const [row] = f.cli('init');
  assert.equal(row.was, old);
  // What a person wrote in the settings is for them to correct.
  const recipe = join(dirname(f.links), 'recipes', 'demo.json');
  const named = `Its settings still name the former folder: ${recipe}`;
  assert.ok(row.notice.endsWith(named), row.notice);
  assert.equal(f.cli('go', id).state, 'delivered');
});

test('Only the clone that was linked takes its tickets over', (t) => {
  const f = start(t);
  const [id, old, copy, other] = [f.asked(), f.cwd, join(f.tmp, 'copy'), join(f.tmp, 'demo')];
  // A copy made while the first one is still there is another project.
  cpSync(old, copy, { recursive: true });
  f.cwd = copy;
  f.says(
    `demo is linked to ${old}, which is still there. For another project: claude-relais init --project NAME. To link this folder instead, move that one first.`,
    'init',
    '--project',
    'demo',
  );
  // From another folder, the command names this one.
  f.cwd = f.tmp;
  f.says(`claude-relais init '${copy}' --project NAME`, 'init', copy, '--project', 'demo');
  f.cwd = copy;
  const [row] = f.cli('init');
  assert.deepEqual([row.id, row.was], ['copy', undefined]);
  // So is a repository that bears the name of one that has gone.
  mkdirSync(other);
  f.cwd = other;
  f.git('init', '-b', 'main', '-q');
  writeFileSync(join(other, 'answer.cjs'), 'module.exports = 40\n');
  f.git('add', '.');
  f.git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-q', '-m', 'Another');
  renameSync(old, join(f.tmp, 'gone'));
  f.says(
    `demo is linked to ${old}, which is not there. If this is the same repository, confirm with claude-relais init --project demo`,
    'init',
  );
  f.says(
    `it does not have the work of ${id}. Link that one, or give them back first: claude-relais release ID`,
    'init',
    '--project',
    'demo',
  );
  const linked = () => JSON.parse(readFileSync(f.links, 'utf8')).demo;
  assert.equal(linked(), old);
  // Given back, the ticket begins again there.
  f.cli('release', id);
  assert.equal(f.cli('init', '--project', 'demo')[0].was, old);
  assert.equal(linked(), other);
  const again = f.cli('go', id);
  assert.equal(again.state, 'delivered', JSON.stringify(again.point));
});

test('An older copy does not pass for the clone that has moved', (t) => {
  const f = start(t);
  // It has all of this one, and not the end of the other.
  f.byHand();
  const id = f.asked();
  const copy = join(f.tmp, 'copy');
  cpSync(f.cwd, copy, { recursive: true });
  assert.equal(f.answer(id).state, 'delivered');
  const old = move(f, 'elsewhere');
  const moved = f.cwd;
  f.cwd = copy;
  f.says(PARTLY, 'init');
  assert.deepEqual([f.cli('doctor').notice, f.cli('where').hint], [PARTLY, PARTLY]);
  const [row] = f.cli('init', '--project', 'copy');
  assert.deepEqual([row.id, row.was], ['copy', undefined]);
  f.cwd = moved;
  assert.deepEqual([f.cli('init')[0].was, f.cli('show', id).ticket.state], [old, 'delivered']);
});

test('A clone that replaced a lost one asks which project it has, once it moves', (t) => {
  const f = start(t);
  assert.equal(f.answer(f.asked()).state, 'delivered');
  const old = move(f, 'lost');
  f.git('clone', '-q', f.cwd, old);
  rmSync(f.cwd, { recursive: true });
  f.cwd = old;
  const id = f.asked();
  f.cli('answer', id, '1');
  move(f, 'renamed shop');
  // Another project here would leave them both behind.
  f.says(PARTLY, 'init');
  const [row] = f.cli('init', '--project', 'demo');
  assert.deepEqual([row.id, row.was], ['demo', old]);
  assert.equal(f.cli('go', id).state, 'delivered');
});

test('Discovery links the other repositories when one of them has a question', (t) => {
  const f = start(t);
  const [id, work] = [f.asked(), join(f.tmp, 'Work')];
  cpSync(f.cwd, join(work, 'copy'), { recursive: true });
  assert.equal(f.answer(id).state, 'delivered');
  move(f, 'elsewhere');
  f.git('clone', '-q', f.cwd, join(work, 'plain'));
  f.cwd = work;
  // Whoever answers is in the folder above.
  const command = 'claude-relais init';
  const asked = PARTLY.replaceAll(command, `${command} '${join(work, 'copy')}'`);
  for (const args of [[], ['--apply', '--check', 'true']]) {
    const [copy, plain] = f.cli('init', '--discover', ...args);
    assert.deepEqual([copy.id, copy.linked, copy.notice], [undefined, false, asked]);
    assert.equal(plain.id, 'plain');
  }
  const [row] = f.cli('init', join(work, 'copy'), '--project', 'second');
  assert.deepEqual([row.id, row.path], ['second', join(work, 'copy')]);
  const links = JSON.parse(readFileSync(f.links, 'utf8'));
  assert.deepEqual(Object.keys(links), ['demo', 'plain', 'second']);
});

test('A copy made to begin another project comes after the clone that has moved', (t) => {
  const f = start(t);
  f.byHand();
  const copy = join(f.tmp, 'copy');
  cpSync(f.cwd, copy, { recursive: true });
  const old = move(f, 'elsewhere');
  const moved = f.cwd;
  f.cwd = copy;
  const hint = `demo was linked at ${old}, and is here now. To have its tickets follow: claude-relais init`;
  const first = 'If this folder is a copy, run that in the original first.';
  f.says(`${hint}. ${first}`, 'init', '--project', 'second');
  f.cwd = moved;
  assert.equal(f.cli('init')[0].was, old);
  f.cwd = copy;
  const [row] = f.cli('init', '--project', 'second');
  assert.deepEqual([row.id, row.was], ['second', undefined]);
});

test('A clone whose worktree has a project of its own takes only its tickets', (t) => {
  const f = start(t);
  const side = join(f.tmp, 'side');
  f.git('worktree', 'add', '-q', '-b', 'side', side);
  const clone = f.cwd;
  f.byHand();
  f.cwd = side;
  f.cli('init', '--project', 'side', '--check', 'node --check answer.cjs');
  f.byHand();
  f.cwd = clone;
  // The other one is still where it was linked.
  let old = move(f, 'store');
  const linked = (row) => [row.id, row.was];
  assert.deepEqual(linked(f.cli('init')[0]), ['demo', old]);
  // Once it is gone too, its tickets are here as well.
  rmSync(side, { recursive: true });
  old = move(f, 'store again');
  const hint = `${f.cwd} has moved, with the tickets of demo, side. Name its project: claude-relais init --project NAME`;
  f.says(hint, 'init');
  assert.equal(f.cli('doctor').notice, hint);
  assert.deepEqual(linked(f.cli('init', '--project', 'demo')[0]), ['demo', old]);
});

test('A clone known only by the tickets of its worktree can still have its own project', (t) => {
  const f = start(t);
  const [clone, side] = [f.cwd, join(f.tmp, 'side')];
  f.git('worktree', 'add', '-q', '-b', 'side', side);
  f.cwd = side;
  f.cli('init', '--project', 'side', '--check', 'node --check answer.cjs');
  f.byHand();
  f.cwd = clone;
  rmSync(side, { recursive: true });
  const old = move(f, 'elsewhere');
  // A name typed by mistake would leave these tickets behind.
  const hint = `side was linked at ${side}, and is here now. To have its tickets follow: claude-relais init. To link demo to this folder instead, add --apply.`;
  f.says(hint, 'init', '--project', 'demo');
  const [row] = f.cli('init', '--project', 'demo', '--apply');
  assert.deepEqual([row.id, row.was], ['demo', old]);
});

test('A project linked at a worktree of its clone follows it too', (t) => {
  const f = start(t);
  const side = join(f.tmp, 'side');
  f.git('worktree', 'add', '-q', '-b', 'side', side);
  const clone = f.cwd;
  f.cwd = side;
  f.cli('init', '--project', 'side', '--check', 'node --check answer.cjs');
  const id = f.asked();
  f.cli('answer', id, '1');
  const old = move(f, 'aside');
  f.cwd = clone;
  f.git('worktree', 'repair', join(f.tmp, 'aside'));
  f.cwd = join(f.tmp, 'aside');
  assert.equal(f.cli('init', '--project', 'side')[0].was, old);
  assert.equal(f.cli('go', id).state, 'approval');
});

for (const how of ['stop', 'release', 'release without its worktree'])
  test(`A ticket done by hand whose clone is lost can be given up · ${how}`, (t) => {
    const f = start(t);
    const { id } = f.draft();
    const { worktree } = f.cli('go', id, '--manual');
    const [old, other] = [f.cwd, join(f.tmp, 'other')];
    f.git('clone', '-q', old, other);
    renameSync(old, join(f.tmp, 'gone'));
    f.cwd = other;
    if (how.endsWith('worktree')) {
      rmSync(worktree, { recursive: true });
      f.says(`demo is linked to ${old}, which is not there.`, 'stop', id);
    }
    f.says(`it does not have the work of ${id}.`, 'init', '--project', 'demo');
    if (how === 'stop') assert.equal(f.cli('stop', id).state, 'paused');
    assert.equal(f.cli('release', id).state, 'open');
    assert.equal(f.cli('init', '--project', 'demo')[0].was, old);
    // It begins again there.
    f.asked({ id });
    assert.equal(f.answer(id).state, 'delivered');
  });

for (const relative of ['false', 'true'])
  test(`A project cloned again in the same place leaves its tickets to the former clone · relative paths: ${relative}`, (t) => {
    const f = start(t);
    f.git('config', 'worktree.useRelativePaths', relative);
    const id = f.asked();
    f.cli('answer', id, '1');
    const old = move(f, 'former');
    const former = f.cwd;
    f.git('clone', '-q', former, old);
    f.cwd = old;
    f.says(`${id} was begun in a clone that is no longer at ${old}.`, 'go', id);
    f.cwd = former;
    const [row] = f.cli('init');
    assert.deepEqual([row.id, row.was], ['demo', old]);
    assert.equal(f.cli('go', id).state, 'delivered');
  });

test('A clone that has moved is not linked anew with another profile', (t) => {
  const f = start(t);
  f.asked();
  // What this device has of a shared profile.
  const local = dirname(f.links);
  renameSync(local, join(dirname(local), 'second'));
  move(f, 'elsewhere');
  delete f.env.RELAIS_PROFILE;
  f.says(
    'demo was linked with the profile second, and has moved. To go on with its tickets: claude-relais init --profile second',
    'init',
  );
  // Named, the profile is the one they want.
  f.env.RELAIS_PROFILE = 'local';
  const [row] = f.cli('init');
  assert.deepEqual([row.id, row.was], ['elsewhere', undefined]);
});
