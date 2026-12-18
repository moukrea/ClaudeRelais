import { daysLate, owedCents } from './fees.mjs';
import { queueOf } from './holds.mjs';
import { isSuspended } from './suspensions.mjs';

// When a loan can be renewed. The answer is worked out in one place, so that
// what a loan says about itself ("renewable") and what a renewal actually
// answers can never disagree.

const REASONS = {
  member_suspended: (loan) => `The member of loan ${loan.id} is suspended`,
  already_returned: (loan) => `Loan ${loan.id} was returned on ${loan.returnedOn}`,
  renewal_limit_reached: (loan, config) =>
    `Loan ${loan.id} was already renewed ${config.maxRenewals} times`,
  tool_reserved: (loan) => `Somebody is waiting for the tool of loan ${loan.id}`,
  loan_overdue: (loan) => `Loan ${loan.id} is too late to be renewed: it was due on ${loan.dueOn}`,
  fees_outstanding: (loan) => `Late fees must be paid before loan ${loan.id} can be renewed`,
};

export function renewalsOf(loan) {
  return loan.renewals ?? 0;
}

// The code of the refusal a renewal would get today, or null when the loan can
// be renewed. A suspension wins over any other reason.
export function renewalRefusal(state, config, today, loan) {
  const member = state.members.find((candidate) => candidate.id === loan.memberId);
  if (member !== undefined && isSuspended(state, config, today, member)) return 'member_suspended';
  if (loan.returnedOn !== null) return 'already_returned';
  if (renewalsOf(loan) >= config.maxRenewals) return 'renewal_limit_reached';
  if (queueOf(state, loan.toolId).length > 0) return 'tool_reserved';
  if (daysLate(loan, today) > config.graceDays) return 'loan_overdue';
  if (owedCents(state, loan.memberId) > 0) return 'fees_outstanding';
  return null;
}

export function refusalMessage(code, loan, config) {
  return REASONS[code](loan, config);
}
