import test from 'node:test';
import assert from 'node:assert/strict';
import { move, post, run } from '../../check.mjs';

test('Transfers conserve units and omit depleted bins', () => {
  const counts = run([
    post('z', 'a', 4),
    post('z', 'C', 1),
    move('z', 'a', 'C', 4),
    post('A', 'shelf', 1),
    move('z', 'C', 'b', 3),
    post('z', 'C', -1),
  ]);
  assert.deepEqual(counts, [
    { sku: 'A', bin: 'shelf', quantity: 1 },
    { sku: 'z', bin: 'C', quantity: 1 },
    { sku: 'z', bin: 'b', quantity: 3 },
  ]);
});

test('Bin and sku keys are distinct even with punctuation', () => {
  assert.deepEqual(run([post('X:s', 'c', 9), post('X', 's:c', 1), move('X:s', 'c', '__proto__', 9)]), [
    { sku: 'X', bin: 's:c', quantity: 1 },
    { sku: 'X:s', bin: '__proto__', quantity: 9 },
  ]);
});

test('An impossible transfer fails where posted', () => {
  const take = move('vise', 'A', 'B', 4);
  run([post('vise', 'A', 4), take]);
  run([post('vise', 'A', 3), take, post('vise', 'A', 6)], [], 2);
  run([post('vise', 'A', 4), post('vise', 'B', Number.MAX_SAFE_INTEGER), take], [], 3);
});

test('Reject mixed and malformed transfer fields', () => {
  const transfer = move('glue', 'a', 'b', 1);
  // A valid first transfer distinguishes a refusal from an unsupported operation.
  for (const bad of [
    { from: 'b' },
    { to: '' },
    { to: 42 },
    { quantity: 0 },
    { quantity: -1 },
    { quantity: 0.5 },
    { bin: 'a', delta: 1 },
    { delta: 1 },
    { sku: '' },
  ]) {
    run([post('glue', 'a', 3), transfer, { ...transfer, ...bad }], [], 3);
  }
});
