import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.mjs';
import { borrowTool, getLoan, returnLoan } from '../src/domain/loans.mjs';
import { addMember, getMember } from '../src/domain/members.mjs';
import { addPayment } from '../src/domain/payments.mjs';
import { placeReservation } from '../src/domain/reservations.mjs';
import { memberStatement } from '../src/domain/statement.mjs';
import { addTool } from '../src/domain/tools.mjs';
import { emptyState, saveState } from '../src/store.mjs';
import { cli, startServer, tempDataFile } from './helpers.mjs';

const config = loadConfig();
const MONDAY = '2026-03-02';

// Ada has a spade (L1, due 12 March) and a chisel (L2, due 23 March) and queues for the drill
// that Grace has out (L3).
function library() {
  const state = emptyState();
  addMember(state, config, '2026-01-05', { name: 'Ada' });
  addMember(state, config, '2026-01-05', { name: 'Grace' });
  addTool(state, config, { name: 'Spade', category: 'garden' });
  addTool(state, config, { name: 'Chisel', category: 'hand' });
  addTool(state, config, { name: 'Drill', category: 'power' });
  borrowTool(state, config, MONDAY, { memberId: 'M1', toolId: 'T1' });
  borrowTool(state, config, MONDAY, { memberId: 'M1', toolId: 'T2' });
  borrowTool(state, config, MONDAY, { memberId: 'M2', toolId: 'T3' });
  placeReservation(state, config, MONDAY, 'T3', { memberId: 'M1' });
  return state;
}

test('the statement gathers tools out, queues, fees, payments and totals', () => {
  const state = library();
  assert.deepEqual(memberStatement(state, config, '2026-03-16', 'M1'), {
    member: { id: 'M1', name: 'Ada' },
    asOf: '2026-03-16',
    loans: [
      {
        loanId: 'L1',
        toolId: 'T1',
        toolName: 'Spade',
        dueOn: '2026-03-12',
        daysLate: 4,
        feeCents: 200,
        renewable: false,
      },
      {
        loanId: 'L2',
        toolId: 'T2',
        toolName: 'Chisel',
        dueOn: '2026-03-23',
        daysLate: 0,
        feeCents: 0,
        renewable: true,
      },
    ],
    reservations: [
      { reservationId: 'R1', toolId: 'T3', toolName: 'Drill', position: 1, holdUntil: null },
    ],
    fees: [],
    payments: [],
    owedCents: 0,
    accruingCents: 200,
    suspended: false,
    suspendedUntil: null,
  });

  returnLoan(state, config, '2026-03-16', 'L1');
  returnLoan(state, config, '2026-03-16', 'L2');
  addPayment(state, '2026-03-16', 'M1', { amountCents: 50 });
  const after = memberStatement(state, config, '2026-03-17', 'M1');
  assert.deepEqual(after.loans, []);
  assert.deepEqual(after.fees, [
    { loanId: 'L1', toolId: 'T1', toolName: 'Spade', returnedOn: '2026-03-16', feeCents: 200 },
  ]);
  assert.deepEqual(after.payments, [{ id: 'P1', paidOn: '2026-03-16', amountCents: 50 }]);
  assert.deepEqual([after.owedCents, after.accruingCents], [150, 0]);
  assert.throws(() => memberStatement(state, config, MONDAY, 'M9'), { code: 'not_found' });
});

test('the statement never disagrees with the loans and the member', () => {
  const state = library();
  returnLoan(state, config, '2026-03-26', 'L3'); // Grace, 19 days late: 28.50 and a late return
  for (const [memberId, day] of [
    ['M1', '2026-03-26'],
    ['M2', '2026-03-26'],
    ['M2', '2026-04-02'],
  ]) {
    const statement = memberStatement(state, config, day, memberId);
    const member = getMember(state, config, day, memberId);
    assert.equal(statement.owedCents, member.owedCents);
    assert.deepEqual(
      [statement.suspended, statement.suspendedUntil],
      [member.suspended, member.suspendedUntil],
    );
    for (const entry of statement.loans) {
      const loan = getLoan(state, config, day, entry.loanId);
      assert.deepEqual(
        [entry.feeCents, entry.renewable, entry.dueOn],
        [loan.feeCents, loan.renewable, loan.dueOn],
      );
    }
  }
  const ada = memberStatement(state, config, '2026-03-26', 'M1');
  // The drill came back: it is held for Ada, first in its queue.
  assert.deepEqual(ada.reservations, [
    { reservationId: 'R1', toolId: 'T3', toolName: 'Drill', position: 1, holdUntil: '2026-03-29' },
  ]);
  // Spade 14 days late (7.00), chisel 3 days late (0.75 rounded down to 0.70).
  assert.equal(ada.accruingCents, 770);
});

test('the statement goes through the API and the command line', async (t) => {
  const data = tempDataFile(t);
  const state = library();
  returnLoan(state, config, '2026-03-15', 'L1');
  saveState(data, state);
  const api = await startServer(t, { data, now: '2026-03-16' });
  const answer = await api.get('/members/M1/statement');
  assert.equal(answer.status, 200);
  assert.equal(answer.body.owedCents, 150);
  assert.equal((await api.get('/members/M9/statement')).status, 404);
  await api.stop();

  assert.deepEqual(
    JSON.parse(cli(['statement', 'M1', '--json'], { data, now: '2026-03-16' }).out),
    answer.body,
  );
  const text = cli(['statement', 'M1'], { data, now: '2026-03-16' }).out.split('\n');
  assert.equal(text[0], 'Statement of Ada (M1) as of 2026-03-16');
  assert.ok(text.includes('  L2  Chisel (T2)  due 2026-03-23, not late'));
  assert.ok(text.includes('  2026-03-15  L1  Spade (T1)  1.50'));
  assert.equal(text.at(-1), 'Owed: 1.50');
});
