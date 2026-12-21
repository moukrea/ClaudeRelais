import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(t, moves, ...args) {
  const dir = mkdtempSync(join(tmpdir(), 'depot-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const journal = join(dir, 'moves.json');
  writeFileSync(journal, JSON.stringify(moves));
  return spawnSync(process.execPath, ['src/stock.mjs', journal, ...args], { encoding: 'utf8' });
}

test('Issued stock leaves only nonempty bins', (t) => {
  const { status, stdout, stderr } = run(t, [
    { sku: 'file', bin: 'B', delta: 3 },
    { sku: 'file', bin: 'A', delta: 4 },
    { sku: 'file', bin: 'A', delta: -4 },
  ]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(JSON.parse(stdout), [{ sku: 'file', bin: 'B', quantity: 3 }]);
});

test('The first negative balance ends the count', (t) => {
  const result = run(t, [{ sku: 'file', bin: 'A', delta: -1 }]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr.trim(), 'Invalid movement 1');
});
