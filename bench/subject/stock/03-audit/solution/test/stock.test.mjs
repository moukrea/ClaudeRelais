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

const receipt = { sku: 'file', bin: 'A', delta: 3 };
const transfer = { sku: 'file', from: 'A', to: 'B', quantity: 3 };
test('Transfer across bins and refuse a double transfer', (t) => {
  assert.deepEqual(JSON.parse(run(t, [receipt, transfer]).stdout), [
    { sku: 'file', bin: 'B', quantity: 3 },
  ]);
  assert.equal(run(t, [receipt, transfer, transfer]).status, 1);
});

test('Check only movements through the cutoff', (t) => {
  const rows = [receipt, transfer, transfer];
  assert.equal(run(t, rows, '--through', '02').status, 0);
  assert.equal(run(t, rows, '--through', '3').status, 1);
});

test('A transfer is counted once even after every unit is issued', (t) => {
  const rows = [receipt, transfer, { sku: 'file', bin: 'B', delta: -3 }];
  assert.deepEqual(JSON.parse(run(t, rows, '--audit').stdout), [
    { sku: 'file', received: 3, issued: 3, moved: 3, onHand: 0 },
  ]);
});
