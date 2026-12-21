import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plan, prepare, remaining } from '../lib/cases.mjs';

export function folder(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'bench-cases-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('One conversation covers two subjects in sequence or two repositories in alternation', () => {
  const chain = plan('chain')[0][1];
  const scoped = plan('scoped');
  const project = plan('project')[0][1];
  const multi = plan('multi')[0][1];
  assert.equal(chain.length, 8);
  assert.equal(scoped.length, 6);
  assert.ok(scoped.every(([, list]) => list.length === 1));
  assert.deepEqual(project.slice(0, chain.length), chain);
  assert.deepEqual(
    multi.map((s) => s.target),
    [
      'toolshed',
      'toolshed',
      'depot',
      'toolshed',
      'toolshed',
      'depot',
      'toolshed',
      'toolshed',
      'depot',
      'toolshed',
      'toolshed',
    ],
  );
  assert.deepEqual(
    multi.map((s) => s.id).sort(),
    project.map((s) => s.id),
  );
  for (const step of multi) {
    const original = project.find((s) => s.id === step.id);
    assert.equal(
      step.request,
      'Work only in the ' + step.target + '/ repository for this request.\n\n' + original.request,
    );
  }
  assert.throws(() => plan('chain', ['stock/01-transfers']), /no such step/);
});

test('A partial pass can resume its own sequence but cannot skip an earlier change', () => {
  const all = plan('multi')[0][1];
  const next = plan('multi', [all[2].id])[0][1];
  assert.throws(() => remaining('multi', next, { steps: all.slice(0, 1) }), /expected chain\/02/);
  const started = { steps: all.slice(0, 2) };
  assert.deepEqual(remaining('multi', next, started), next);
  assert.deepEqual(remaining('multi', all, started), all.slice(2));
  assert.deepEqual(remaining('multi', next, { steps: all }), []);
});

test('The second subject starts from identical files in one or two Git repositories', (t) => {
  const root = folder(t);
  const standalone = prepare(join(root, 'chain'), 'chain');
  const project = prepare(join(root, 'combined'), 'project');
  const multi = prepare(join(root, 'workspace'), 'multi');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  assert.equal(
    git(standalone.toolshed, 'rev-parse', 'HEAD^{tree}'),
    git(multi.toolshed, 'rev-parse', 'HEAD^{tree}'),
  );
  for (const name of ['src/stock.mjs', 'test/stock.test.mjs', 'stock.md']) {
    assert.equal(fs.existsSync(join(standalone.toolshed, name)), false);
    assert.deepEqual(
      fs.readFileSync(join(project.toolshed, name)),
      fs.readFileSync(join(multi.depot, name)),
    );
  }
  for (const dir of [project.toolshed, multi.toolshed, multi.depot]) {
    assert.equal(git(dir, 'status', '--porcelain'), '');
    assert.equal(git(dir, 'branch', '--show-current'), 'main');
    assert.equal(git(dir, 'rev-parse', '--show-toplevel'), fs.realpathSync(dir));
    assert.ok(git(dir, 'ls-files', 'dist').length);
  }
  assert.throws(() => prepare(join(root, 'workspace'), 'multi'), /empty project directory/);
});

test('Previewing any plan on either side writes nothing and invokes no model', (t) => {
  const root = folder(t);
  const out = join(root, 'absent');
  const run = (side, scenario, ...args) =>
    execFileSync(
      process.execPath,
      ['bench/run.mjs', '--out', out, '--case', scenario, '--side', side, ...args],
      { encoding: 'utf8', env: { ...process.env, PATH: root }, stdio: 'pipe' },
    );
  for (const scenario of ['chain', 'scoped', 'project', 'multi']) {
    const preview = (side) => run(side, scenario).split('\n').slice(1);
    const plain = preview('plain');
    assert.deepEqual(plain, preview('relais'));
    const steps = plan(scenario).flatMap(([, list]) => list);
    assert.deepEqual(
      plain.filter((s) => s.includes('→')).map((s) => s.split(' (')[0].trim()),
      steps.map((step) => step.id + ' → ' + step.target),
    );
    assert.match(plain.at(-2), /Nothing was started/);
  }
  assert.throws(() => run('relais', 'chain', '--only', 'stock/01-transfers'), /no such step/);
  assert.throws(() => run('plain', 'chain', '--budget', 'Infinity', '--real'), /Usage/);
  assert.equal(fs.existsSync(out), false);
});

test('Private pass data stays out of the parent repository and a new pass cannot reuse a store', (t) => {
  const parent = folder(t);
  const git = (...args) => execFileSync('git', args, { cwd: parent, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  const root = join(parent, 'passes', 'chain');
  prepare(root, 'chain');
  fs.writeFileSync(join(root, 'pass.json'), '{}');
  fs.mkdirSync(join(root, 'state'));
  fs.writeFileSync(join(root, 'state', 'local.json'), '{}');
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(fs.statSync(root).mode & 0o077, 0);
  const old = join(parent, 'other');
  fs.mkdirSync(join(old, 'state'), { recursive: true });
  assert.throws(() => prepare(old, 'chain'), /new pass directory/);
  assert.deepEqual(fs.readdirSync(old), ['state']);
});
