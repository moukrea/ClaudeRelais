import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.mjs';
import { daysLate, feeFor } from '../src/domain/fees.mjs';
import { borrowTool, getLoan, returnLoan } from '../src/domain/loans.mjs';
import { addMember, getMember } from '../src/domain/members.mjs';
import { addPayment } from '../src/domain/payments.mjs';
import { termsFor } from '../src/domain/terms.mjs';
import { addTool } from '../src/domain/tools.mjs';
import { formatCents } from '../src/money.mjs';
import { emptyState, parseState } from '../src/store.mjs';
import { cli, tempDataFile } from './helpers.mjs';

const config = loadConfig();
const DAY = '2026-03-02';

function library() {
  const state = emptyState();
  addMember(state, config, '2026-01-05', { name: 'Ada' });
  addTool(state, config, { name: 'Chisel', category: 'hand' });
  addTool(state, config, { name: 'Spade', category: 'garden' });
  addTool(state, config, { name: 'Drill', category: 'power' });
  return state;
}

test('nothing is charged within the grace period, then every late day counts', () => {
  assert.equal(feeFor(config, termsFor(config, 'garden'), 0), 0);
  assert.equal(feeFor(config, termsFor(config, 'garden'), 2), 0);
  assert.equal(feeFor(config, termsFor(config, 'garden'), 3), 150);
  assert.equal(feeFor(config, termsFor(config, 'power'), 4), 600);
});

test('the fee of a loan is capped, then rounded down to ten cents', () => {
  assert.equal(feeFor(config, termsFor(config, 'hand'), 3), 70);
  assert.equal(feeFor(config, termsFor(config, 'hand'), 4), 100);
  assert.equal(feeFor(config, termsFor(config, 'hand'), 5), 120);
  assert.equal(feeFor(config, termsFor(config, 'hand'), 40), 500);
  assert.equal(feeFor(config, termsFor(config, 'garden'), 30), 1000);
  assert.equal(feeFor(config, termsFor(config, 'power'), 21), 3000);
  assert.equal(
    feeFor({ ...config, graceDays: 0, feeRoundingCents: 1 }, termsFor(config, 'hand'), 1),
    25,
  );
});

test('late days are calendar days after the due date', () => {
  const loan = { dueOn: '2026-03-09' };
  assert.equal(daysLate(loan, '2026-03-07'), 0);
  assert.equal(daysLate(loan, '2026-03-09'), 0);
  assert.equal(daysLate(loan, '2026-03-12'), 3);
});

test('a loan shows its running fee, then the fee charged when it came back', () => {
  const state = library();
  borrowTool(state, config, '2026-03-02', { memberId: 'M1', toolId: 'T2' });
  assert.equal(getLoan(state, config, '2026-03-14', 'L1').feeCents, 0);
  assert.equal(getLoan(state, config, '2026-03-16', 'L1').feeCents, 200);
  assert.equal(getMember(state, config, DAY, 'M1').owedCents, 0);
  assert.equal(returnLoan(state, config, '2026-03-15', 'L1').feeCents, 150);
  assert.equal(getLoan(state, config, '2026-04-30', 'L1').feeCents, 150);
  assert.equal(getMember(state, config, DAY, 'M1').owedCents, 150);
});

test('payments reduce what a member owes and never exceed it', () => {
  const state = library();
  borrowTool(state, config, '2026-03-02', { memberId: 'M1', toolId: 'T3' });
  returnLoan(state, config, '2026-03-11', 'L1');
  assert.equal(getMember(state, config, DAY, 'M1').owedCents, 600);
  assert.deepEqual(addPayment(state, '2026-03-12', 'M1', { amountCents: 250 }), {
    id: 'P1',
    memberId: 'M1',
    amountCents: 250,
    paidOn: '2026-03-12',
  });
  assert.equal(getMember(state, config, DAY, 'M1').owedCents, 350);
  assert.throws(() => addPayment(state, '2026-03-12', 'M1', { amountCents: 351 }), {
    code: 'overpayment',
  });
  for (const amountCents of [0, -5, 1.5, '100', undefined]) {
    assert.throws(() => addPayment(state, '2026-03-12', 'M1', { amountCents }), {
      code: 'invalid_input',
    });
  }
  assert.throws(() => addPayment(state, '2026-03-12', 'M9', { amountCents: 10 }), { code: 'not_found' });
  assert.equal(addPayment(state, '2026-03-13', 'M1', { amountCents: 350 }).id, 'P2');
  assert.equal(getMember(state, config, DAY, 'M1').owedCents, 0);
});

test('a file from before late fees still loads: no payments, returned loans cost nothing', () => {
  const state = parseState(
    JSON.stringify({
      version: 1,
      counters: { member: 1, tool: 1, loan: 1 },
      members: [{ id: 'M1', name: 'Ada', joinedOn: '2026-01-05' }],
      tools: [{ id: 'T1', name: 'Spade', category: 'garden' }],
      loans: [
        {
          id: 'L1',
          memberId: 'M1',
          toolId: 'T1',
          borrowedOn: '2026-01-05',
          dueOn: '2026-01-19',
          returnedOn: '2026-02-20',
        },
      ],
    }),
  );
  assert.equal(getLoan(state, config, '2026-03-02', 'L1').feeCents, 0);
  assert.equal(getMember(state, config, DAY, 'M1').owedCents, 0);
});

test('the pay command records a payment and amounts are printed with two decimals', (t) => {
  const at = { data: tempDataFile(t), now: '2026-03-02' };
  cli(['member', 'add', 'Ada'], at);
  cli(['tool', 'add', 'Drill', '--category', 'power'], at);
  cli(['borrow', 'M1', 'T1'], at);
  const back = cli(['return', 'L1'], { ...at, now: '2026-03-11' });
  assert.equal(back.out, 'L1 returned 2026-03-11, late fee 6.00');
  assert.equal(cli(['pay', 'M1', '250'], { ...at, now: '2026-03-12' }).out, 'P1 M1 paid 2.50');
  assert.match(cli(['member', 'list'], at).out, /M1\s+Ada\s+2026-03-02\s+3\.50\s+fine/);
  const tooMuch = cli(['pay', 'M1', '351'], at);
  assert.equal(tooMuch.code, 1);
  assert.match(tooMuch.err, /^error: overpayment: /);
  assert.equal(cli(['pay', 'M1', 'a lot'], at).code, 1);
  assert.equal(formatCents(5), '0.05');
  assert.equal(formatCents(123456), '1234.56');
});
