import { conflict, notFound } from '../errors.mjs';
import { nextId } from '../store.mjs';
import { findMember } from './members.mjs';
import { findTool, isOnLoan } from './tools.mjs';
import { optionalFlag, requireId, requireObject } from './validate.mjs';

// Loans: who has which tool, since when, and when it is due back.

const DAY_MS = 86_400_000;

function addDays(date, days) {
  const instant = new Date(`${date}T00:00:00Z`);
  return new Date(instant.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export function loanView(state, loan) {
  return {
    id: loan.id,
    memberId: loan.memberId,
    toolId: loan.toolId,
    borrowedOn: loan.borrowedOn,
    dueOn: loan.dueOn,
    returnedOn: loan.returnedOn,
  };
}

export function findLoan(state, id) {
  const loan = state.loans.find((candidate) => candidate.id === id);
  if (loan === undefined) throw notFound('Loan', id);
  return loan;
}

export function openLoansOf(state, memberId) {
  return state.loans.filter((loan) => loan.memberId === memberId && loan.returnedOn === null);
}

// A tool is overdue from the day after its due date: not on the due date itself.
export function isOverdue(loan, today) {
  return loan.returnedOn === null && loan.dueOn < today;
}

export function borrowTool(state, config, today, input) {
  const body = requireObject(input);
  const member = findMember(state, requireId(body, 'memberId'));
  const tool = findTool(state, requireId(body, 'toolId'));
  if (isOnLoan(state, tool.id)) {
    throw conflict('tool_unavailable', `${tool.name} (${tool.id}) is already on loan`);
  }
  if (openLoansOf(state, member.id).length >= config.maxLoans) {
    throw conflict('loan_limit_reached', `${member.name} already has ${config.maxLoans} tools out`);
  }
  const loan = {
    id: nextId(state, 'loan'),
    memberId: member.id,
    toolId: tool.id,
    borrowedOn: today,
    dueOn: addDays(today, config.loanDays),
    returnedOn: null,
  };
  state.loans.push(loan);
  return loanView(state, loan);
}

export function returnLoan(state, today, loanId) {
  const loan = state.loans.find((candidate) => candidate.id === loanId);
  if (loan === undefined) throw notFound('Member', loanId);
  if (loan.returnedOn !== null) {
    throw conflict('already_returned', `Loan ${loan.id} was already returned on ${loan.returnedOn}`);
  }
  loan.returnedOn = today;
  return loanView(state, loan);
}

export function getLoan(state, id) {
  return loanView(state, findLoan(state, id));
}

// filters: { memberId?: string, open?: flag, overdue?: flag }
// "open" keeps the loans that are not returned yet; "overdue" keeps those among
// them whose due date has passed.
export function listLoans(state, today, filters = {}) {
  const open = optionalFlag(filters.open, 'open');
  const overdue = optionalFlag(filters.overdue, 'overdue');
  const memberId = filters.memberId ?? undefined;
  if (memberId !== undefined) findMember(state, memberId);
  return state.loans
    .filter((loan) => memberId === undefined || loan.memberId === memberId)
    .filter((loan) => open === undefined || (loan.returnedOn === null) === open)
    .filter((loan) => overdue === undefined || isOverdue(loan, today) === overdue)
    .map((loan) => loanView(state, loan));
}
