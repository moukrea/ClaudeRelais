import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cases, plan, prepare, remaining } from '../lib/cases.mjs';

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

test('The cases of real use are one conversation each, with the messages of a step kept apart', () => {
  const all = ['everyday', 'long', 'orchestration', 'backlog', 'heavy'].map((name) => plan(name));
  assert.ok(all.every((groups) => groups.length === 1));
  const [everyday, long, orchestration, backlog, heavy] = all.map(([[, steps]]) => steps);
  assert.equal(everyday.length, 9);
  const turns = everyday.flatMap((step) => step.turns);
  assert.equal(turns.filter((turn) => turn.expects === 'answer').length, 3);
  // Half of what people type is shorter than 44 words.
  const words = turns.map((turn) => turn.say.split(/\s+/).length);
  assert.ok(words.sort((a, b) => a - b)[Math.floor(words.length / 2)] < 44, String(words));
  assert.ok(turns.some((turn) => turn.say === 'yes, go ahead'));
  assert.deepEqual(
    long.map((step) => step.id),
    [...plan('scoped').flatMap(([, list]) => list), ...plan('project')[0][1]].map((step) => step.id),
  );
  assert.deepEqual(
    long.slice(6).map((step) => step.request),
    plan('project')[0][1].map((step) => step.request),
  );
  // Both sides get the requests of the other cases, word for word.
  const [first, second] = orchestration.map((step) => step.request);
  for (const id of ['chain/01-loan-rules', 'stock/01-transfers', 'scoped/03-flag-on-shelf'])
    assert.ok(first.includes(long.find((step) => step.id === id).request), id);
  assert.match(first, /in parallel, in the background/);
  assert.doesNotMatch(first + second, /\{\{/);
  // One message holds all that the long conversation asks for bit by bit, but for the
  // small tickets that the loan rules replace. The last one comes as a follow-up.
  const [release, last] = backlog.map((step) => step.request);
  const replaced = ['01-overdue-boundary', '05-rules-typo', '06-shared-add-days'];
  const kept = long.filter((step) => !replaced.some((name) => step.id === 'scoped/' + name));
  assert.equal(kept.length, 14);
  for (const step of kept)
    assert.ok((step === kept.at(-1) ? last : release).includes(step.request), step.id);
  assert.match(release, /agents in the background, in parallel/);
  // The heavy conversation gets the eight requests of the chain in two orders.
  const [, ...orders] = heavy.map((step) => step.request);
  for (const [n, step] of plan('chain')[0][1].entries())
    assert.ok(orders[Math.floor(n / 4)].includes(step.request), step.id);
});

test('A heavy conversation starts by reading the same year of notes on both sides', (t) => {
  const [one, two] = [folder(t), folder(t)].map((root) => prepare(root, 'heavy').toolshed);
  const [first] = plan('heavy')[0][1];
  const names = first.turns[0].say.match(/docs\/log\/\S+\.md/g);
  assert.deepEqual(
    names.map((name) => name.slice(9)),
    fs.readdirSync(join(one, 'docs/log')),
  );
  const [a, b] = [one, two].map((dir) => names.map((name) => fs.readFileSync(join(dir, name), 'utf8')));
  assert.deepEqual(a, b);
  // Long enough to weigh, short enough for one reading each.
  for (const text of a) assert.ok(text.length > 40000 && text.length < 70000, String(text.length));
});

test('A step that asks for a push says so', () => {
  const asks = plan('everyday')[0][1].filter((step) => /\bpush\b/.test(step.request));
  assert.deepEqual(
    asks.map((step) => [step.id, step.pushes]),
    [['everyday/06-several-and-push', true]],
  );
});

test('A pass that can push has somewhere to push to, and only that one', (t) => {
  const root = folder(t);
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const { toolshed } = prepare(join(root, 'everyday'), 'everyday');
  assert.equal(git(toolshed, 'remote'), 'origin');
  assert.equal(git(toolshed, 'rev-parse', 'origin/main'), git(toolshed, 'rev-parse', 'HEAD'));
  assert.equal(git(toolshed, 'status', '--porcelain', '--branch'), '## main...origin/main');
  const long = prepare(join(root, 'long'), 'long').toolshed;
  assert.equal(git(long, 'remote'), '');
  assert.ok(fs.existsSync(join(long, 'stock.md')) && !fs.existsSync(join(toolshed, 'stock.md')));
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
  for (const scenario of cases) {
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
  // The cases with precise requests name a model, the others follow the person's own.
  const title = (...args) => run('plain', ...args).split('\n')[0];
  assert.match(title('chain'), /· chain · claude-opus-5-6 at high · in/);
  assert.match(title('everyday'), /· native at native · no plugins, no memory · in/);
  assert.match(title('long'), /· no plugins, no memory · window of 160000 tokens · in/);
  const mixed = ['--model', 'claude-haiku-5-5', '--effort', 'low', '--extensions', 'none'];
  assert.match(title('chain', ...mixed), /· claude-haiku-5-5 at low · no plugins, no memory · in/);
  const away = run('plain', 'long', '--pause', '65');
  assert.match(away, /65 minutes away\n {2}chain\/01[^]*65 minutes away\n {2}stock\/01/);
  assert.throws(() => run('plain', 'long', '--window', '50000'), /Usage/);
  assert.throws(() => run('plain', 'chain', '--pause', '65'), /Usage/);
  const early = ['--pause', '65', '--pause-at', 'chain/01-loan-rules'];
  assert.throws(() => run('plain', 'chain', ...early), /no pause before chain\/01/);
  assert.equal(fs.existsSync(out), false);
});

test('A pass says which Relais it measured, and does so before the first session', (t) => {
  const root = folder(t);
  const bin = join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['git', 'which'])
    fs.symlinkSync(execFileSync('which', [name], { encoding: 'utf8' }).trim(), join(bin, name));
  // They only give their version: Relais then refuses to set up its store, and nothing is opened.
  const versions = { claude: '2.1.355 (Claude Code)', 'claude-relais': 'claude-relais 0.18.3' };
  for (const [name, text] of Object.entries(versions)) {
    const script = `#!/bin/sh\n[ "$1" = --version ] && echo '${text}'\n`;
    fs.writeFileSync(join(bin, name), script, { mode: 0o755 });
  }
  const args = ['--side', 'relais', '--case', 'chain', '--out', join(root, 'pass')];
  const { status, stderr } = spawnSync(
    process.execPath,
    ['bench/run.mjs', ...args, '--budget', '1', '--real'],
    { encoding: 'utf8', env: { HOME: root, TMPDIR: root, PATH: bin } },
  );
  assert.equal(status, 1);
  assert.match(stderr, /Stopped: claude-relais init/);
  const state = JSON.parse(fs.readFileSync(join(root, 'pass', 'chain', 'pass.json'), 'utf8'));
  assert.equal(state.version, '0.18.3');
  assert.equal(state.setup.claude, versions.claude);
  assert.match(state.setup.relais, /^[0-9a-f]{64}$/);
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
