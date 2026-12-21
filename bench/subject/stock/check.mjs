// Exercise only the submitted command in the copied project. All inputs are
// independent, including refusals. The source journal must stay unchanged.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const post = (sku, bin, delta) => ({ sku, bin, delta });
export const move = (sku, from, to, quantity) => ({ sku, from, to, quantity });

export function run(rows, args = [], failure) {
  const dir = mkdtempSync(join(tmpdir(), 'depot-check-'));
  try {
    const file = join(dir, 'stock journal.json');
    if (rows !== undefined) writeFileSync(file, JSON.stringify(rows));
    const { status, stdout, stderr, error } = spawnSync(
      process.execPath,
      ['src/stock.mjs', file, ...args],
      { encoding: 'utf8', timeout: 4000 },
    );
    assert.ifError(error);
    if (rows !== undefined) assert.equal(readFileSync(file, 'utf8'), JSON.stringify(rows));
    if (failure !== undefined) {
      const badOptions = failure === 'options';
      assert.equal(status, badOptions ? 2 : 1, stderr);
      assert.equal(stdout, '');
      assert.equal(stderr.trim(), badOptions ? 'Invalid options' : 'Invalid movement ' + failure);
      return;
    }
    assert.equal(status, 0, stderr);
    assert.equal(stderr, '');
    return JSON.parse(stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
