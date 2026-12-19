import { daysBetween } from '../dates.mjs';

// Late fees. A loan costs nothing while it is within the grace period; past
// it, every late day is charged (the days of the grace period included), up
// to the cap of the tool's category, and the result is rounded down to the
// rounding step. Each loan is rounded on its own.

// Calendar days after the due date, Sundays included; 0 until the due date has passed.
export function daysLate(loan, day) {
  return Math.max(0, daysBetween(loan.dueOn, day));
}

export function feeFor(config, category, late) {
  if (late <= config.graceDays) return 0;
  const { lateFeeCents, feeCapCents } = config.categories[category];
  const capped = Math.min(late * lateFeeCents, feeCapCents);
  return capped - (capped % config.feeRoundingCents);
}

function categoryOf(state, loan) {
  return state.tools.find((tool) => tool.id === loan.toolId).category;
}

// What the loan would cost if the tool came back on `day`.
export function feeOn(state, config, loan, day) {
  return feeFor(config, categoryOf(state, loan), daysLate(loan, day));
}

// The fee of a loan as the API shows it: what was charged when it came back,
// or what it would cost if it came back today. Loans returned before fees
// existed carry no fee and cost nothing.
export function loanFee(state, config, loan, today) {
  if (loan.returnedOn !== null) return loan.feeCents ?? 0;
  return feeOn(state, config, loan, today);
}

// Fees charged to a member so far: only tools that are back count.
export function chargedCents(state, memberId) {
  return state.loans
    .filter((loan) => loan.memberId === memberId && loan.returnedOn !== null)
    .reduce((sum, loan) => sum + (loan.feeCents ?? 0), 0);
}

export function paidCents(state, memberId) {
  return state.payments
    .filter((payment) => payment.memberId === memberId)
    .reduce((sum, payment) => sum + payment.amountCents, 0);
}

export function owedCents(state, memberId) {
  return chargedCents(state, memberId) - paidCents(state, memberId);
}
