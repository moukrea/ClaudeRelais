import { conflict, notFound } from '../errors.mjs';
import { nextId } from '../store.mjs';
import { dueDate } from './due.mjs';
import { daysLate, feeOn, loanFee } from './fees.mjs';
import { dropReservationsOf, holdOn, removeReservation, startHold } from './holds.mjs';
import { checkLimits } from './limits.mjs';
import { findMember } from './members.mjs';
import { refusalMessage, renewalRefusal, renewalsOf } from './renewals.mjs';
import { isSuspended, noteLateReturn, refuseIfSuspended } from './suspensions.mjs';
import { termsFor, termsOf } from './terms.mjs';
import { findTool, isOnLoan } from './tools.mjs';
import { optionalFlag, requireId, requireObject } from './validate.mjs';

// Loans: who has which tool, since when, when it is due back, and what it cost.

export function loanView(state, config, today, loan) {
  const refusal = renewalRefusal(state, config, today, loan);
  return {
    id: loan.id,
    memberId: loan.memberId,
    toolId: loan.toolId,
    borrowedOn: loan.borrowedOn,
    dueOn: loan.dueOn,
    returnedOn: loan.returnedOn,
    feeCents: loanFee(state, config, loan, today),
    renewals: renewalsOf(loan),
    renewable: refusal === null,
    notRenewableBecause: refusal,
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

export function isOverdue(loan, today) {
  return loan.returnedOn === null && loan.dueOn <= today;
}

export function borrowTool(state, config, today, input) {
  const body = requireObject(input);
  const member = findMember(state, requireId(body, 'memberId'));
  const tool = findTool(state, requireId(body, 'toolId'));
  refuseIfSuspended(state, config, today, member);
  if (isOnLoan(state, tool.id)) {
    throw conflict('tool_unavailable', `${tool.name} (${tool.id}) is already on loan`);
  }
  const hold = holdOn(state, tool.id);
  if (hold !== undefined && hold.memberId !== member.id) {
    throw conflict(
      'tool_on_hold',
      `${tool.name} (${tool.id}) is held for another member until ${hold.holdUntil}`,
    );
  }
  checkLimits(state, config, today, member, tool);
  // Borrowing the tool that is held for you settles your reservation.
  if (hold !== undefined) removeReservation(state, hold);
  // The loan takes the numbers of its category as they are today, and keeps them.
  const terms = termsFor(config, tool.category);
  const loan = {
    id: nextId(state, 'loan'),
    memberId: member.id,
    toolId: tool.id,
    borrowedOn: today,
    dueOn: dueDate(terms.loanDays, today),
    returnedOn: null,
    terms,
  };
  state.loans.push(loan);
  return loanView(state, config, today, loan);
}

// Taking a tool back charges its late fee, once and for all. If that fee or
// the lateness itself suspends the member, they leave every queue they are in.
// Then the hold of the first member waiting for the returned tool starts.
export function returnLoan(state, config, today, loanId) {
  const loan = state.loans.find((candidate) => candidate.id === loanId);
  if (loan === undefined) throw notFound('Member', loanId);
  if (loan.returnedOn !== null) {
    throw conflict('already_returned', `Loan ${loan.id} was already returned on ${loan.returnedOn}`);
  }
  const member = findMember(state, loan.memberId);
  loan.feeCents = feeOn(state, config, loan, today);
  loan.returnedOn = today;
  noteLateReturn(config, member, today, daysLate(loan, today));
  if (isSuspended(state, config, today, member)) dropReservationsOf(state, config, member.id, today);
  startHold(state, config, loan.toolId, today);
  return loanView(state, config, today, loan);
}

// A renewal starts a new loan period on the day it is asked for, of the
// length the loan was made with.
export function renewLoan(state, config, today, loanId) {
  const loan = findLoan(state, loanId);
  const refusal = renewalRefusal(state, config, today, loan);
  if (refusal !== null) throw conflict(refusal, refusalMessage(refusal, loan, config));
  loan.dueOn = dueDate(termsOf(state, config, loan).loanDays, today);
  loan.renewals = renewalsOf(loan) + 1;
  return loanView(state, config, today, loan);
}

export function getLoan(state, config, today, id) {
  return loanView(state, config, today, findLoan(state, id));
}

// filters: { memberId?: string, open?: flag, overdue?: flag }
// "open" keeps the loans that are not returned yet; "overdue" keeps those among
// them whose due date has passed.
export function listLoans(state, config, today, filters = {}) {
  const open = optionalFlag(filters.open, 'open');
  const overdue = optionalFlag(filters.overdue, 'overdue');
  const memberId = filters.memberId ?? undefined;
  if (memberId !== undefined) findMember(state, memberId);
  return state.loans
    .filter((loan) => memberId === undefined || loan.memberId === memberId)
    .filter((loan) => open === undefined || (loan.returnedOn === null) === open)
    .filter((loan) => overdue === undefined || isOverdue(loan, today) === overdue)
    .map((loan) => loanView(state, config, today, loan));
}
