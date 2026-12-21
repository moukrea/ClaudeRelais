import test from 'node:test';
import assert from 'node:assert/strict';
import { move, post, run } from '../../check.mjs';

const rows = [
  post('z', 'A', 8),
  post('B', 'A', 1),
  move('z', 'A', 'B', 6),
  post('B', 'A', -1),
  move('z', 'B', 'C', 5),
  post('z', 'C', -2),
];
test('Audit groups receipts, issues and moved units by sku', () => {
  assert.deepEqual(run(rows, ['--audit']), [
    { sku: 'B', received: 1, issued: 1, moved: 0, onHand: 0 },
    { sku: 'z', received: 8, issued: 2, moved: 11, onHand: 6 },
  ]);
  assert.deepEqual(run([], ['--audit']), []);
});

test('Audit respects the cutoff in either option order', () => {
  for (const args of [
    ['--through', '1', '--audit'],
    ['--audit', '--through', '1'],
  ]) {
    assert.deepEqual(run(rows, args), [{ sku: 'z', received: 8, issued: 0, moved: 0, onHand: 8 }]);
  }
});

test('Audit enforces stock and option errors', () => {
  run([...rows, move('z', 'B', 'A', 2)], ['--audit'], 7);
  run(rows, ['--audit', '--audit'], 'options');
});
