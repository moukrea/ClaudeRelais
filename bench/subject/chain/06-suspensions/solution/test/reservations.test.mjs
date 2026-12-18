import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.mjs';
import { settleHolds } from '../src/domain/holds.mjs';
import { borrowTool, returnLoan } from '../src/domain/loans.mjs';
import { addMember } from '../src/domain/members.mjs';
import { listReservations, placeReservation } from '../src/domain/reservations.mjs';
import { addTool, getTool, listTools } from '../src/domain/tools.mjs';
import { emptyState, saveState } from '../src/store.mjs';
import { cli, tempDataFile } from './helpers.mjs';

const config = loadConfig();

// Ada has the Chisel (T1) out since 2 March; Grace, Edgar and Barbara are members too.
function library() {
  const state = emptyState();
  for (const name of ['Ada', 'Grace', 'Edgar', 'Barbara'])
    addMember(state, config, '2026-01-05', { name });
  addTool(state, config, { name: 'Chisel', category: 'hand' });
  addTool(state, config, { name: 'Mallet', category: 'hand' });
  borrowTool(state, config, '2026-03-02', { memberId: 'M1', toolId: 'T1' });
  return state;
}

test('members queue for a tool that is out, first come first served', () => {
  const state = library();
  assert.deepEqual(placeReservation(state, config, '2026-03-03', 'T1', { memberId: 'M2' }), {
    id: 'R1',
    toolId: 'T1',
    memberId: 'M2',
    placedOn: '2026-03-03',
    position: 1,
    holdUntil: null,
  });
  assert.equal(placeReservation(state, config, '2026-03-04', 'T1', { memberId: 'M3' }).position, 2);
  assert.deepEqual(
    listReservations(state, 'T1').map((entry) => [entry.memberId, entry.position]),
    [
      ['M2', 1],
      ['M3', 2],
    ],
  );
  assert.throws(() => placeReservation(state, config, '2026-03-04', 'T1', { memberId: 'M2' }), {
    code: 'already_reserved',
  });
  assert.throws(() => placeReservation(state, config, '2026-03-04', 'T2', { memberId: 'M2' }), {
    code: 'tool_available',
  });
  assert.throws(() => placeReservation(state, config, '2026-03-04', 'T9', { memberId: 'M2' }), {
    code: 'not_found',
  });
  assert.throws(() => placeReservation(state, config, '2026-03-04', 'T1', {}), {
    code: 'invalid_input',
  });
});

test('a returned tool is held three days for the first in the queue', () => {
  const state = library();
  placeReservation(state, config, '2026-03-03', 'T1', { memberId: 'M2' });
  placeReservation(state, config, '2026-03-04', 'T1', { memberId: 'M3' });
  returnLoan(state, config, '2026-03-10', 'L1');
  const tool = getTool(state, 'T1');
  assert.deepEqual([tool.available, tool.heldFor, tool.holdUntil], [false, 'M2', '2026-03-13']);
  assert.deepEqual(
    listTools(state, config, { available: true }).map((entry) => entry.id),
    ['T2'],
  );
  assert.throws(() => borrowTool(state, config, '2026-03-11', { memberId: 'M3', toolId: 'T1' }), {
    code: 'tool_on_hold',
  });
  assert.equal(settleHolds(state, config, '2026-03-13'), false);
  assert.equal(borrowTool(state, config, '2026-03-13', { memberId: 'M2', toolId: 'T1' }).id, 'L2');
  assert.deepEqual(
    listReservations(state, 'T1').map((entry) => [entry.memberId, entry.position, entry.holdUntil]),
    [['M3', 1, null]],
  );
  assert.equal(getTool(state, 'T1').heldFor, null);
});

test('holds that ran out pass down the queue, each starting the day after the one before', () => {
  const state = library();
  for (const memberId of ['M2', 'M3', 'M4'])
    placeReservation(state, config, '2026-03-03', 'T1', { memberId });
  returnLoan(state, config, '2026-03-10', 'L1');
  // M2 through 13 March, M3 from 14 through 17 March, M4 from 18 through 21 March.
  assert.equal(settleHolds(state, config, '2026-03-19'), true);
  const tool = getTool(state, 'T1');
  assert.deepEqual([tool.heldFor, tool.holdUntil], ['M4', '2026-03-21']);
  assert.equal(listReservations(state, 'T1').length, 1);
  assert.equal(settleHolds(state, config, '2026-03-21'), false);
  assert.equal(settleHolds(state, config, '2026-03-22'), true);
  assert.deepEqual(listReservations(state, 'T1'), []);
  assert.equal(getTool(state, 'T1').available, true);
});

test('the command line sees holds too', (t) => {
  const data = tempDataFile(t);
  const state = library();
  placeReservation(state, config, '2026-03-03', 'T1', { memberId: 'M2' });
  saveState(data, state);
  assert.equal(cli(['return', 'L1'], { data, now: '2026-03-10' }).code, 0);
  assert.match(
    cli(['tool', 'list'], { data, now: '2026-03-11' }).out,
    /T1\s+Chisel\s+hand\s+held for M2 until 2026-03-13/,
  );
  const refused = cli(['borrow', 'M3', 'T1'], { data, now: '2026-03-11' });
  assert.equal(refused.code, 1);
  assert.match(refused.err, /^error: tool_on_hold: /);
  // The hold ran out on 13 March and nobody else was waiting.
  assert.match(
    cli(['tool', 'list'], { data, now: '2026-03-14' }).out,
    /T1\s+Chisel\s+hand\s+on the shelf/,
  );
});
