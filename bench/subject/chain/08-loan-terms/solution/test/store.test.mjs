import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { emptyState, loadState, nextId, parseState, saveState } from '../src/store.mjs';
import { tempDataFile } from './helpers.mjs';

test('a data file that does not exist is an empty library', (t) => {
  const file = tempDataFile(t);
  assert.deepEqual(loadState(file), emptyState());
  assert.equal(fs.existsSync(file), false);
});

test('what is saved is what is loaded', (t) => {
  const file = tempDataFile(t);
  const state = emptyState();
  state.members.push({ id: nextId(state, 'member'), name: 'Ada', joinedOn: '2026-01-05' });
  state.tools.push({ id: nextId(state, 'tool'), name: 'Claw hammer', category: 'hand' });
  saveState(file, state);
  assert.deepEqual(loadState(file), state);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).version, 2);
});

test('ids are a letter and a running number', () => {
  const state = emptyState();
  assert.equal(nextId(state, 'member'), 'M1');
  assert.equal(nextId(state, 'member'), 'M2');
  assert.equal(nextId(state, 'tool'), 'T1');
  assert.equal(nextId(state, 'loan'), 'L1');
  assert.deepEqual(state.counters, { member: 2, tool: 1, loan: 1, payment: 0, reservation: 0 });
});

test('missing collections and counters are read as empty', () => {
  const state = parseState(
    '{ "version": 1, "members": [{ "id": "M1", "name": "Ada", "joinedOn": "2026-01-05" }] }',
  );
  assert.equal(state.version, 1);
  assert.deepEqual(state.tools, []);
  assert.deepEqual(state.loans, []);
  assert.deepEqual(state.payments, []);
  assert.deepEqual(state.reservations, []);
  assert.deepEqual(state.counters, { member: 0, tool: 0, loan: 0, payment: 0, reservation: 0 });
  assert.equal(state.members.length, 1);
});

test('another format version is refused', () => {
  assert.throws(() => parseState('{ "version": 7 }'), { code: 'unsupported_version' });
  assert.throws(() => parseState('{ "version": 3 }'), { code: 'unsupported_version' });
  assert.equal(parseState('{ "version": 2 }').version, 2);
  assert.throws(() => parseState('{ "members": [] }'), { code: 'unsupported_version' });
});

test('a file that is not a data file is refused', () => {
  assert.throws(() => parseState('not json'), { code: 'corrupt_data' });
  assert.throws(() => parseState('[]'), { code: 'corrupt_data' });
  assert.throws(() => parseState('{ "version": 1, "loans": {} }'), { code: 'corrupt_data' });
  assert.throws(() => parseState('{ "version": 1, "counters": { "loan": -1 } }'), {
    code: 'corrupt_data',
  });
});
