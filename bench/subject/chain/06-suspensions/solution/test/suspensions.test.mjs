import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.mjs';
import { borrowTool, getLoan, renewLoan, returnLoan } from '../src/domain/loans.mjs';
import { addMember, getMember } from '../src/domain/members.mjs';
import { addPayment } from '../src/domain/payments.mjs';
import { listReservations, placeReservation } from '../src/domain/reservations.mjs';
import { addTool, getTool } from '../src/domain/tools.mjs';
import { emptyState } from '../src/store.mjs';
import { cli, tempDataFile } from './helpers.mjs';

const config = loadConfig();
const MONDAY = '2026-03-02';

// Ada has a drill (T1, due 7 March) and a chisel (T2, due 23 March); Grace has a plane (T3) and a
// saw (T4), due 23 March; T5 is on the shelf.
function library() {
  const state = emptyState();
  for (const name of ['Ada', 'Grace', 'Edgar']) addMember(state, config, '2026-01-05', { name });
  addTool(state, config, { name: 'Drill', category: 'power' });
  for (const name of ['Chisel', 'Plane', 'Saw', 'Mallet'])
    addTool(state, config, { name, category: 'hand' });
  borrowTool(state, config, MONDAY, { memberId: 'M1', toolId: 'T1' });
  borrowTool(state, config, MONDAY, { memberId: 'M1', toolId: 'T2' });
  borrowTool(state, config, MONDAY, { memberId: 'M2', toolId: 'T3' });
  borrowTool(state, config, MONDAY, { memberId: 'M2', toolId: 'T4' });
  return state;
}

const standing = (state, today, id) => {
  const member = getMember(state, config, today, id);
  return [member.suspended, member.suspendedUntil];
};

test('owing 10.00 or more suspends, paying below it ends the suspension', () => {
  const state = library();
  returnLoan(state, config, '2026-03-13', 'L1'); // 6 days late: 9.00
  assert.deepEqual(standing(state, '2026-03-13', 'M1'), [false, null]);

  const other = library();
  returnLoan(other, config, '2026-03-14', 'L1'); // 7 days late: 10.50
  assert.deepEqual(standing(other, '2026-03-14', 'M1'), [true, null]);
  assert.throws(() => borrowTool(other, config, '2026-03-14', { memberId: 'M1', toolId: 'T5' }), {
    code: 'member_suspended',
  });
  addPayment(other, '2026-03-14', 'M1', { amountCents: 50 });
  assert.deepEqual(standing(other, '2026-03-14', 'M1'), [true, null]);
  addPayment(other, '2026-03-14', 'M1', { amountCents: 50 });
  assert.deepEqual(standing(other, '2026-03-14', 'M1'), [false, null]);
  assert.equal(borrowTool(other, config, '2026-03-14', { memberId: 'M1', toolId: 'T5' }).id, 'L5');
});

test('a return more than 14 days late suspends for 7 days, the day of return included', () => {
  const state = library();
  returnLoan(state, config, '2026-04-06', 'L3'); // due 23 March: 14 days late
  assert.deepEqual(standing(state, '2026-04-06', 'M2'), [false, null]);
  returnLoan(state, config, '2026-04-07', 'L4'); // 15 days late
  assert.deepEqual(standing(state, '2026-04-07', 'M2'), [true, '2026-04-13']);
  assert.deepEqual(standing(state, '2026-04-13', 'M2'), [true, '2026-04-13']);
  assert.deepEqual(standing(state, '2026-04-14', 'M2'), [false, null]);
  assert.throws(() => borrowTool(state, config, '2026-04-13', { memberId: 'M2', toolId: 'T5' }), {
    code: 'member_suspended',
  });
  assert.equal(borrowTool(state, config, '2026-04-14', { memberId: 'M2', toolId: 'T5' }).memberId, 'M2');
});

test('a suspended member cannot renew or reserve, whatever else is wrong', () => {
  const state = library();
  returnLoan(state, config, '2026-03-14', 'L1');
  assert.equal(getLoan(state, config, '2026-03-14', 'L2').notRenewableBecause, 'member_suspended');
  assert.throws(() => renewLoan(state, config, '2026-03-14', 'L2'), { code: 'member_suspended' });
  assert.equal(getLoan(state, config, '2026-03-14', 'L1').notRenewableBecause, 'member_suspended');
  assert.throws(() => placeReservation(state, config, '2026-03-14', 'T3', { memberId: 'M1' }), {
    code: 'member_suspended',
  });
  assert.throws(() => placeReservation(state, config, '2026-03-14', 'T5', { memberId: 'M1' }), {
    code: 'member_suspended',
  });
  assert.equal(returnLoan(state, config, '2026-03-14', 'L2').returnedOn, '2026-03-14');
});

test('a member who becomes suspended leaves every queue, and a hold passes on that day', () => {
  const state = library();
  placeReservation(state, config, MONDAY, 'T3', { memberId: 'M1' });
  placeReservation(state, config, MONDAY, 'T3', { memberId: 'M3' });
  placeReservation(state, config, MONDAY, 'T4', { memberId: 'M1' });
  placeReservation(state, config, MONDAY, 'T4', { memberId: 'M3' });
  returnLoan(state, config, '2026-03-13', 'L3'); // T3 is held for Ada through 16 March
  assert.equal(getTool(state, 'T3').heldFor, 'M1');
  returnLoan(state, config, '2026-03-14', 'L1'); // Ada now owes 10.50
  const tool = getTool(state, 'T3');
  assert.deepEqual([tool.heldFor, tool.holdUntil], ['M3', '2026-03-17']);
  assert.deepEqual(
    listReservations(state, 'T4').map((entry) => [entry.memberId, entry.position]),
    [['M3', 1]],
  );
});

test('the member list of the command line shows who is suspended', (t) => {
  const at = { data: tempDataFile(t), now: MONDAY };
  cli(['member', 'add', 'Ada'], at);
  cli(['tool', 'add', 'Drill', '--category', 'power'], at);
  cli(['borrow', 'M1', 'T1'], at);
  assert.match(cli(['member', 'list'], at).out, /M1\s+Ada\s+2026-03-02\s+0\.00\s+fine/);
  cli(['return', 'L1'], { ...at, now: '2026-03-25' }); // 18 days late: 27.00 and a late return
  assert.match(
    cli(['member', 'list'], { ...at, now: '2026-03-26' }).out,
    /M1\s+Ada\s+2026-03-02\s+27\.00\s+suspended through 2026-03-31/,
  );
  const refused = cli(['borrow', 'M1', 'T1'], { ...at, now: '2026-03-26' });
  assert.equal(refused.code, 1);
  assert.match(refused.err, /^error: member_suspended: /);
});
