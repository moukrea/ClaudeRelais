import test from 'node:test';
import assert from 'node:assert/strict';
import { move, post, run } from '../../check.mjs';

const rows = [post('saw', 'A', 2), move('saw', 'A', 'B', 2), post('saw', 'A', -1)];
test('A cutoff selects a prefix before validation', () => {
  assert.deepEqual(run(rows, ['--through', '0']), []);
  assert.deepEqual(run(rows, ['--through', '001']), [{ sku: 'saw', bin: 'A', quantity: 2 }]);
  assert.deepEqual(run(rows, ['--through', '2']), [{ sku: 'saw', bin: 'B', quantity: 2 }]);
  run(rows, ['--through', '3'], 3);
});

test('A large cutoff and the default retain all movements', () => {
  const valid = rows.slice(0, 2);
  assert.deepEqual(run(valid, ['--through', '50']), run(valid));
  run(rows, [], 3);
});

test('Cutoff parsing is strict and precedes file access', () => {
  assert.deepEqual(run([], ['--through', '0']), []);
  for (const bad of [
    [],
    ['-1'],
    ['1.5'],
    [''],
    ['1e2'],
    ['+1'],
    ['9007199254740992'],
    ['3', '--through', '4'],
    ['1', '--extra'],
  ])
    run(undefined, ['--through', ...bad], 'options');
});
