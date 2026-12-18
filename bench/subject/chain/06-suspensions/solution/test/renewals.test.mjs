import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.mjs';
import { borrowTool, getLoan, renewLoan, returnLoan } from '../src/domain/loans.mjs';
import { addMember } from '../src/domain/members.mjs';
import { addPayment } from '../src/domain/payments.mjs';
import { placeReservation } from '../src/domain/reservations.mjs';
import { addTool } from '../src/domain/tools.mjs';
import { emptyState, parseState } from '../src/store.mjs';
import { cli, tempDataFile } from './helpers.mjs';

const config = loadConfig();
const MONDAY = '2026-03-02';

// Ada has a spade (T1, due 12 March), a chisel (T2, due 23 March) and nothing else.
function library() {
  const state = emptyState();
  addMember(state, config, '2026-01-05', { name: 'Ada' });
  addMember(state, config, '2026-01-05', { name: 'Grace' });
  addTool(state, config, { name: 'Spade', category: 'garden' });
  addTool(state, config, { name: 'Chisel', category: 'hand' });
  addTool(state, config, { name: 'Drill', category: 'power' });
  borrowTool(state, config, MONDAY, { memberId: 'M1', toolId: 'T1' });
  borrowTool(state, config, MONDAY, { memberId: 'M1', toolId: 'T2' });
  return state;
}

const whyNot = (state, today, id) => getLoan(state, config, today, id).notRenewableBecause;

test('a renewal starts a new loan period on the day it is asked for', () => {
  const state = library();
  const renewed = renewLoan(state, config, '2026-03-10', 'L1');
  assert.deepEqual([renewed.dueOn, renewed.renewals, renewed.renewable], ['2026-03-20', 1, true]);
  // A power tool renewed on Tuesday 3 March would be due on Sunday 8 March.
  borrowTool(state, config, MONDAY, { memberId: 'M2', toolId: 'T3' });
  assert.equal(renewLoan(state, config, '2026-03-03', 'L3').dueOn, '2026-03-09');
});

test('a loan can be renewed twice', () => {
  const state = library();
  renewLoan(state, config, '2026-03-03', 'L2');
  assert.equal(renewLoan(state, config, '2026-03-04', 'L2').renewals, 2);
  assert.throws(() => renewLoan(state, config, '2026-03-05', 'L2'), { code: 'renewal_limit_reached' });
  assert.equal(whyNot(state, '2026-03-05', 'L2'), 'renewal_limit_reached');
});

test('a renewal is refused when somebody waits, when the loan is too late, when fees are owed', () => {
  const state = library();
  assert.equal(whyNot(state, '2026-03-14', 'L1'), null);
  assert.equal(whyNot(state, '2026-03-15', 'L1'), 'loan_overdue');
  assert.throws(() => renewLoan(state, config, '2026-03-15', 'L1'), { code: 'loan_overdue' });

  placeReservation(state, config, '2026-03-04', 'T2', { memberId: 'M2' });
  assert.throws(() => renewLoan(state, config, '2026-03-05', 'L2'), { code: 'tool_reserved' });

  returnLoan(state, config, '2026-03-15', 'L1');
  assert.equal(whyNot(state, '2026-03-15', 'L1'), 'already_returned');
  assert.throws(() => renewLoan(state, config, '2026-03-15', 'L1'), { code: 'already_returned' });
  assert.throws(() => renewLoan(state, config, '2026-03-15', 'L9'), { code: 'not_found' });
});

test('fees must be paid before a renewal', () => {
  const state = library();
  returnLoan(state, config, '2026-03-15', 'L1');
  assert.throws(() => renewLoan(state, config, '2026-03-15', 'L2'), { code: 'fees_outstanding' });
  addPayment(state, '2026-03-15', 'M1', { amountCents: 150 });
  // 15 March + 21 days is Sunday 5 April.
  assert.equal(renewLoan(state, config, '2026-03-15', 'L2').dueOn, '2026-04-06');
});

test('a loan that is late within the grace period can be renewed and is no longer late', () => {
  const state = library();
  const renewed = renewLoan(state, config, '2026-03-14', 'L1');
  assert.deepEqual([renewed.dueOn, renewed.feeCents], ['2026-03-24', 0]);
});

test('loans from a file older than renewals were never renewed', () => {
  const state = parseState(
    JSON.stringify({
      version: 1,
      members: [{ id: 'M1', name: 'Ada', joinedOn: '2026-01-05' }],
      tools: [{ id: 'T1', name: 'Spade', category: 'garden' }],
      loans: [
        {
          id: 'L1',
          memberId: 'M1',
          toolId: 'T1',
          borrowedOn: MONDAY,
          dueOn: '2026-03-12',
          returnedOn: null,
        },
      ],
    }),
  );
  assert.equal(getLoan(state, config, '2026-03-10', 'L1').renewals, 0);
  assert.equal(renewLoan(state, config, '2026-03-10', 'L1').renewals, 1);
});

test('the renew command renews a loan', (t) => {
  const at = { data: tempDataFile(t), now: MONDAY };
  cli(['member', 'add', 'Ada'], at);
  cli(['tool', 'add', 'Spade', '--category', 'garden'], at);
  cli(['borrow', 'M1', 'T1'], at);
  assert.equal(cli(['renew', 'L1'], { ...at, now: '2026-03-10' }).out, 'L1 renewed, due 2026-03-20');
  assert.equal(JSON.parse(cli(['renew', 'L1', '--json'], { ...at, now: '2026-03-11' }).out).renewals, 2);
  const third = cli(['renew', 'L1'], { ...at, now: '2026-03-12' });
  assert.equal(third.code, 1);
  assert.match(third.err, /^error: renewal_limit_reached: /);
});
