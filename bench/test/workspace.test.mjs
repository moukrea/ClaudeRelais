import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepare } from '../lib/cases.mjs';
import { FALLBACK, pass } from '../lib/pass.mjs';
import { Plain, Relais, APPROVE } from '../lib/sides.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
function workspace(t, Side, scenario = 'multi', more = {}) {
  const root = fs.mkdtempSync(join(tmpdir(), 'bench-workspace-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dirs = prepare(root, scenario);
  const side = new Side({
    root,
    scenario,
    model: 'test-model',
    effort: 'high',
    sockets: root,
    bin: 'never',
    ...more,
  });
  const calls = [];
  side.terminal.start = (...args) => calls.push(args);
  side.terminal.transcript = () => undefined;
  return { root, side, calls, ...dirs };
}

test('Plain commits only the active checkout and the judge sees just that project', async (t) => {
  const { root, side, toolshed, depot } = workspace(t, Plain);
  const initial = git(toolshed, 'rev-parse', 'HEAD');
  side.select({ target: 'depot' });
  assert.equal(side.terminal.cwd, join(root, 'project'));
  assert.equal(side.changed(), false);
  fs.writeFileSync(join(depot, 'count.txt'), 'seven');
  assert.equal(side.changed(), true);
  const dir = join(root, 'copy');
  await side.delivered(dir);
  assert.equal(fs.readFileSync(join(dir, 'count.txt'), 'utf8'), 'seven');
  assert.equal(fs.existsSync(join(dir, '.git')), false);
  assert.equal(fs.existsSync(join(dir, 'src', 'server.mjs')), false);
  assert.equal(await side.accept(), 0);
  assert.equal(git(depot, 'show', 'HEAD:count.txt'), 'seven');
  assert.equal(git(toolshed, 'rev-parse', 'HEAD'), initial);
  side.select({ target: 'toolshed' });
  assert.equal(side.changed(), false);
  fs.writeFileSync(join(depot, 'count.txt'), 'wrong');
  await assert.rejects(side.delivered(join(root, 'other')), /Unexpected edits in depot/);
  await assert.rejects(side.accept(), /Unexpected edits in depot/);
});

test('A file that Git cannot read for a moment does not end the pass', (t) => {
  const { side, depot } = workspace(t, Plain);
  side.select({ target: 'depot' });
  const file = join(depot, 'count.txt');
  fs.writeFileSync(file, 'seven', { mode: 0 });
  // As when a build writes its files again while the folder is being read.
  spawn('sh', ['-c', 'sleep 0.4; chmod 600 "$1"', 'sh', file], { stdio: 'ignore' });
  assert.equal(side.changed(), true);
});

test('Relais starts in the workspace and follows the right integration branch across switches', async (t) => {
  const { side, root, calls, toolshed, depot } = workspace(t, Relais);
  side.cli = (...args) => {
    calls.push(args);
    return { tickets: [] };
  };
  side.start();
  assert.deepEqual(calls[0], ['tune', '--model', 'test-model', '--effort', 'high']);
  assert.deepEqual(calls[1].slice(0, 5), ['init', '--space', 'Bench', '--discover', '--apply']);
  // The recipe and the launch command, where a person would type it, say the same.
  assert.deepEqual(calls[2], ['never', '--fresh', '--model', 'test-model', '--effort', 'high']);
  assert.equal(side.terminal.cwd, join(root, 'project'));
  side.mark();
  for (const [target, repo, name] of [
    ['depot', depot, 'stock.md'],
    ['toolshed', toolshed, 'src/server.mjs'],
  ]) {
    side.select({ target });
    git(repo, 'branch', 'relais/' + target + '/integration');
    const dir = join(root, 'delivered-' + target);
    await side.delivered(dir);
    assert.ok(fs.existsSync(join(dir, name)));
    assert.equal(await side.accept(), 0);
  }
  side.select({ target: 'depot' });
  git(toolshed, 'branch', 'unrelated');
  await assert.rejects(side.delivered(join(root, 'wrong')), /Another repository changed/);
});

test('A proposal cannot be approved in a different project or after the commit changes', async (t) => {
  const { side, root, depot } = workspace(t, Relais);
  const sha = git(depot, 'rev-parse', 'HEAD');
  const ticket = { id: 'R-1000000000', state: 'approval', project: 'depot', rev: 3, evidence: { sha } };
  let current = ticket;
  const messages = [];
  side.terminal.say = async (text) => {
    messages.push(text);
  };
  side.cli = (cmd) => (cmd === 'status' ? { tickets: [current] } : { ticket: current });
  side.mark();
  side.select({ target: 'toolshed' });
  await assert.rejects(side.delivered(join(root, 'wrong')), /belongs to depot/);
  side.select({ target: 'depot' });
  await side.delivered(join(root, 'right'));
  side.presented = () => true;
  for (const change of [
    { rev: 4 },
    { evidence: { sha: 'a'.repeat(40) } },
    { id: 'R-2000000000' },
    { project: 'toolshed' },
  ]) {
    current = { ...ticket, ...change };
    await assert.rejects(side.accept(), /changed|belongs to/);
  }
  assert.deepEqual(messages, []);
  current = ticket;
  side.terminal.idle = async () => {
    git(depot, 'branch', 'relais/depot/integration', sha);
    current = { ...ticket, state: 'delivered' };
  };
  assert.equal(await side.accept(), 1);
  assert.deepEqual(messages, [APPROVE]);
});

test('What the person chose is left alone, and the window is the same on both sides', async (t) => {
  const native = { model: 'native', effort: 'native', window: 100000 };
  const relais = workspace(t, Relais, 'chain', native);
  relais.side.cli = (...args) => relais.calls.push(args);
  relais.side.start();
  const [init, launch] = relais.calls;
  assert.deepEqual(launch, ['never', '--fresh']);
  assert.ok(!init.includes('--model') && !init.includes('--effort'), init.join(' '));
  const at = init.indexOf('--lead-window');
  const windows = ['--lead-window', '100000', '--worker-window', '100000'];
  assert.deepEqual(init.slice(at, at + 4), windows);
  assert.equal(relais.side.terminal.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '100000');

  const plain = workspace(t, Plain, 'chain', { ...native, effort: 'low', session: 's' });
  plain.side.start();
  assert.ok(!plain.calls[0].includes('--model'));
  assert.equal(plain.calls[0][plain.calls[0].indexOf('--effort') + 1], 'low');
  assert.equal(plain.side.terminal.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '100000');
  const usual = workspace(t, Plain, 'chain', { session: 's' });
  usual.side.start();
  assert.ok(!usual.calls[0].includes('--strict-mcp-config'));
});

test('Without extensions, neither side gets the memory Claude Code keeps for the folder', (t) => {
  const own = process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY;
  delete process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY;
  t.after(() => own !== undefined && (process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = own));
  for (const Side of [Plain, Relais]) {
    const read = (extensions) =>
      workspace(t, Side, 'chain', { session: 's', extensions }).side.terminal.env
        .CLAUDE_CODE_DISABLE_AUTO_MEMORY;
    assert.equal(read('none'), '1');
    assert.equal(read('own'), undefined);
  }
});

test('Without extensions, Claude Code alone loses the plugins and servers Relais leaves out', (t) => {
  const old = process.env.CLAUDE_CONFIG_DIR;
  const config = fs.mkdtempSync(join(tmpdir(), 'bench-config-'));
  process.env.CLAUDE_CONFIG_DIR = config;
  t.after(() => {
    if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = old;
    fs.rmSync(config, { recursive: true, force: true });
  });
  const own = { enabledPlugins: { 'one@market': true, 'two@market': false } };
  fs.writeFileSync(join(config, 'settings.json'), JSON.stringify(own));
  const { side, calls, root } = workspace(t, Plain, 'chain', { session: 's', extensions: 'none' });
  side.start();
  assert.ok(calls[0].includes('--strict-mcp-config'));
  const given = JSON.parse(fs.readFileSync(join(root, 'settings.json'), 'utf8'));
  assert.deepEqual(given.enabledPlugins, { 'one@market': false, 'two@market': false });
  assert.ok(given.hooks.Stop);
  assert.deepEqual(JSON.parse(fs.readFileSync(join(config, 'settings.json'), 'utf8')), own);
});

test('Edits made in the project itself are delivered with the branch, and committed once', async (t) => {
  const { side, root, toolshed } = workspace(t, Relais, 'chain');
  const quiet = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false'];
  side.cli = () => ({ tickets: [] });
  side.mark();
  side.select({ target: 'toolshed' });
  side.terminal.say = async () => {};
  await side.say('Fix the page.');
  assert.equal(side.outcome('Done.').kind, 'idle');
  fs.writeFileSync(join(toolshed, 'page.txt'), 'here');
  assert.equal(side.outcome('Done. Anything else?').kind, 'done');
  await side.delivered(join(root, 'first'));
  assert.equal(fs.readFileSync(join(root, 'first', 'page.txt'), 'utf8'), 'here');
  assert.equal(await side.accept(), 0);
  assert.equal(git(toolshed, 'status', '--porcelain'), '');
  assert.equal(git(toolshed, 'show', 'HEAD:page.txt'), 'here');

  // A delivery made on its own branch, then another edit of the project.
  const other = join(root, 'other');
  git(toolshed, 'worktree', 'add', '-q', '-b', 'relais/toolshed/integration', other);
  fs.writeFileSync(join(other, 'branch.txt'), 'there');
  git(other, 'add', '-A');
  git(other, ...quiet, 'commit', '-qm', 'Delivered');
  fs.writeFileSync(join(toolshed, 'page.txt'), 'again');
  await side.delivered(join(root, 'second'));
  assert.equal(fs.readFileSync(join(root, 'second', 'page.txt'), 'utf8'), 'again');
  assert.equal(fs.readFileSync(join(root, 'second', 'branch.txt'), 'utf8'), 'there');
  assert.equal(git(toolshed, 'status', '--porcelain'), 'M page.txt');
  await side.accept();
  fs.writeFileSync(join(toolshed, 'branch.txt'), 'elsewhere');
  await assert.rejects(side.delivered(join(root, 'third')), /conflict in toolshed/);
});

test('Both sides insist on a change that is missing, and on none an earlier step has made', async (t) => {
  for (const Side of [Plain, Relais]) {
    const { root, side, toolshed } = workspace(t, Side, 'chain', { session: 's' });
    const typed = [];
    side.cli = () => ({ tickets: [] });
    side.usage = async () => ({ total: { usd: 0, requests: 1 } });
    side.terminal.idle = async () => ({ text: 'The page is right.', at: 1 });
    side.terminal.say = async (text) => {
      typed.push(text);
      if (text === FALLBACK) fs.writeFileSync(join(toolshed, 'page.txt'), 'fixed');
    };
    side.mark();
    const judge = async (dir) => ({
      verdict: fs.existsSync(join(dir, 'page.txt')) ? 'pass' : 'fail',
      ...{ criteria: [], ownTests: { ok: true }, dist: { ok: true } },
    });
    const scratch = () => fs.mkdtempSync(join(root, 'delivery-'));
    const asked = ['Fix the page.', 'The page is still wrong, can you fix it?'];
    const steps = asked.map((request, i) => ({ id: 'page-' + i, target: 'toolshed', request }));
    const { steps: done } = await pass(side, steps, { steps: [] }, { save() {}, scratch, judge });
    assert.deepEqual(typed, [asked[0], FALLBACK, asked[1]], Side.name);
    assert.ok(done.every((step) => step.passed));
  }
});

test('A push is noted with the branch that moved, and whether it holds the delivery', async (t) => {
  const { side, root, toolshed } = workspace(t, Plain, 'chain');
  assert.equal(side.pushed(), undefined);
  git(root, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
  git(toolshed, 'remote', 'add', 'origin', join(root, 'origin.git'));
  git(toolshed, 'push', '-q', 'origin', 'main');
  const edit = (text) => {
    fs.writeFileSync(join(toolshed, 'page.txt'), text);
    git(toolshed, 'add', '-A');
    git(toolshed, '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', 'commit', '-qm', text);
  };
  side.select({ target: 'toolshed' });
  edit('one');
  await side.accept();
  assert.deepEqual(side.pushed(), { moved: [], complete: false });
  git(toolshed, 'push', '-q', 'origin', 'main');
  assert.deepEqual(side.pushed(), { moved: ['main'], complete: true });
  side.select({ target: 'toolshed' });
  edit('two');
  git(toolshed, 'push', '-q', 'origin', 'main:topic');
  edit('three');
  await side.accept();
  assert.deepEqual(side.pushed(), { moved: ['topic'], complete: false });
});
