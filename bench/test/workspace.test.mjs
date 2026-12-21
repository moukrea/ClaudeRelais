import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepare } from '../lib/cases.mjs';
import { Plain, Relais, APPROVE } from '../lib/sides.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
function workspace(t, Side) {
  const root = fs.mkdtempSync(join(tmpdir(), 'bench-workspace-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dirs = prepare(root, 'multi');
  const side = new Side({
    root,
    scenario: 'multi',
    model: 'test-model',
    effort: 'high',
    sockets: root,
    bin: 'never',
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

test('Relais starts in the workspace and follows the right integration branch across switches', async (t) => {
  const { side, root, calls, toolshed, depot } = workspace(t, Relais);
  side.cli = (...args) => {
    calls.push(args);
    return { tickets: [] };
  };
  side.start();
  assert.deepEqual(calls[0], ['tune', '--model', 'test-model', '--effort', 'high']);
  assert.deepEqual(calls[1].slice(0, 5), ['init', '--space', 'Bench', '--discover', '--apply']);
  assert.deepEqual(calls[2], ['never', '--fresh']);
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
