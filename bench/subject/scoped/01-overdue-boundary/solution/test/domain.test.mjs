import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.mjs';
import { borrowTool, getLoan, listLoans, returnLoan } from '../src/domain/loans.mjs';
import { addMember, getMember, listMembers } from '../src/domain/members.mjs';
import { addTool, getTool, listTools } from '../src/domain/tools.mjs';
import { emptyState } from '../src/store.mjs';

const config = loadConfig();
const DAY = '2026-03-02';

// A library with one member and a few tools of each kind.
function library() {
  const state = emptyState();
  addMember(state, '2026-01-05', { name: 'Ada' });
  for (const [name, category] of [
    ['Claw hammer', 'hand'],
    ['Chisel set', 'hand'],
    ['Spade', 'garden'],
    ['Rake', 'garden'],
    ['Drill', 'power'],
    ['Sander', 'power'],
  ]) {
    addTool(state, config, { name, category });
  }
  return state;
}

test('members get an id and the date they joined', () => {
  const state = emptyState();
  assert.deepEqual(addMember(state, DAY, { name: 'Ada' }), { id: 'M1', name: 'Ada', joinedOn: DAY });
  assert.deepEqual(addMember(state, DAY, { name: 'Grace' }).id, 'M2');
  assert.equal(listMembers(state).length, 2);
  assert.equal(getMember(state, 'M2').name, 'Grace');
  assert.throws(() => getMember(state, 'M3'), {
    code: 'not_found',
    message: 'Member M3 does not exist',
  });
  assert.throws(() => addMember(state, DAY, {}), { code: 'invalid_input' });
  assert.throws(() => addMember(state, DAY, { name: 'x'.repeat(81) }), { code: 'invalid_input' });
});

test('tools belong to a category of the config', () => {
  const state = emptyState();
  const tool = addTool(state, config, { name: 'Spade', category: 'garden' });
  assert.deepEqual(tool, { id: 'T1', name: 'Spade', category: 'garden', available: true });
  assert.throws(() => addTool(state, config, { name: 'Kettle', category: 'kitchen' }), {
    code: 'invalid_input',
  });
  assert.throws(() => addTool(state, config, { category: 'hand' }), { code: 'invalid_input' });
  assert.throws(() => getTool(state, 'T2'), { code: 'not_found', message: 'Tool T2 does not exist' });
});

test('a loan is due 14 days after the tool is borrowed', () => {
  const state = library();
  const loan = borrowTool(state, config, DAY, { memberId: 'M1', toolId: 'T1' });
  assert.deepEqual(loan, {
    id: 'L1',
    memberId: 'M1',
    toolId: 'T1',
    borrowedOn: '2026-03-02',
    dueOn: '2026-03-16',
    returnedOn: null,
  });
  assert.equal(
    borrowTool(state, config, '2026-12-25', { memberId: 'M1', toolId: 'T2' }).dueOn,
    '2027-01-08',
  );
});

test('a tool that is out cannot be borrowed, and comes back on the shelf when returned', () => {
  const state = library();
  addMember(state, DAY, { name: 'Grace' });
  borrowTool(state, config, DAY, { memberId: 'M1', toolId: 'T5' });
  assert.equal(getTool(state, 'T5').available, false);
  assert.throws(() => borrowTool(state, config, DAY, { memberId: 'M2', toolId: 'T5' }), {
    code: 'tool_unavailable',
  });
  assert.deepEqual(
    listTools(state, config, { available: true }).map((tool) => tool.id),
    ['T1', 'T2', 'T3', 'T4', 'T6'],
  );
  assert.equal(returnLoan(state, '2026-03-05', 'L1').returnedOn, '2026-03-05');
  assert.equal(getTool(state, 'T5').available, true);
  assert.throws(() => returnLoan(state, '2026-03-06', 'L1'), { code: 'already_returned' });
  assert.equal(borrowTool(state, config, '2026-03-06', { memberId: 'M2', toolId: 'T5' }).id, 'L2');
});

test('a member cannot have more tools than the limit', () => {
  const state = library();
  for (const toolId of ['T1', 'T2', 'T3', 'T4', 'T5']) {
    borrowTool(state, config, DAY, { memberId: 'M1', toolId });
  }
  assert.throws(() => borrowTool(state, config, DAY, { memberId: 'M1', toolId: 'T6' }), {
    code: 'loan_limit_reached',
  });
  returnLoan(state, DAY, 'L1');
  assert.equal(borrowTool(state, config, DAY, { memberId: 'M1', toolId: 'T6' }).id, 'L6');
});

test('borrowing needs a known member and a known tool', () => {
  const state = library();
  assert.throws(() => borrowTool(state, config, DAY, { memberId: 'M9', toolId: 'T1' }), {
    code: 'not_found',
  });
  assert.throws(() => borrowTool(state, config, DAY, { memberId: 'M1', toolId: 'T9' }), {
    code: 'not_found',
  });
  assert.throws(() => borrowTool(state, config, DAY, { memberId: 'M1' }), { code: 'invalid_input' });
  assert.throws(() => borrowTool(state, config, DAY, { memberId: 'one', toolId: 'T1' }), {
    code: 'invalid_input',
  });
  assert.throws(() => getLoan(state, 'L1'), { code: 'not_found', message: 'Loan L1 does not exist' });
});

test('tools and loans can be filtered', () => {
  const state = library();
  borrowTool(state, config, DAY, { memberId: 'M1', toolId: 'T1' });
  borrowTool(state, config, DAY, { memberId: 'M1', toolId: 'T3' });
  returnLoan(state, '2026-03-04', 'L1');
  assert.deepEqual(
    listTools(state, config, { category: 'garden' }).map((tool) => tool.id),
    ['T3', 'T4'],
  );
  assert.throws(() => listTools(state, config, { category: 'kitchen' }), { code: 'invalid_input' });
  assert.deepEqual(
    listLoans(state, DAY, { open: true }).map((loan) => loan.id),
    ['L2'],
  );
  assert.deepEqual(
    listLoans(state, '2026-03-20', { overdue: true }).map((loan) => loan.id),
    ['L2'],
  );
  assert.deepEqual(listLoans(state, '2026-03-10', { overdue: true }), []);
  // Due on 16 March: not overdue that day, overdue the day after.
  assert.deepEqual(listLoans(state, '2026-03-16', { overdue: true }), []);
  assert.deepEqual(
    listLoans(state, '2026-03-17', { overdue: true }).map((loan) => loan.id),
    ['L2'],
  );
  assert.equal(listLoans(state, DAY, { memberId: 'M1' }).length, 2);
  assert.throws(() => listLoans(state, DAY, { memberId: 'M9' }), { code: 'not_found' });
  assert.throws(() => listLoans(state, DAY, { open: 'maybe' }), { code: 'invalid_input' });
});
