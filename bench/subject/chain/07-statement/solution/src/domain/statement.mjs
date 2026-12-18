import { daysLate } from './fees.mjs';
import { loanView } from './loans.mjs';
import { findMember, memberView } from './members.mjs';
import { reservationView } from './reservations.mjs';

// Where a member stands, in one answer: what they have out, what they queue
// for, what they were charged and paid, what they owe. Nothing is worked out
// here: every figure comes from the same functions as the rest of the API, so
// the statement cannot disagree with a loan, a reservation or the member.

export function memberStatement(state, config, today, memberId) {
  const member = findMember(state, memberId);
  const standing = memberView(state, config, today, member);
  const toolName = (toolId) => state.tools.find((tool) => tool.id === toolId)?.name ?? toolId;
  const theirs = state.loans.filter((loan) => loan.memberId === member.id);

  const loans = theirs
    .filter((loan) => loan.returnedOn === null)
    .map((loan) => {
      const view = loanView(state, config, today, loan);
      return {
        loanId: loan.id,
        toolId: loan.toolId,
        toolName: toolName(loan.toolId),
        dueOn: loan.dueOn,
        daysLate: daysLate(loan, today),
        feeCents: view.feeCents,
        renewable: view.renewable,
      };
    });

  const reservations = state.reservations
    .filter((reservation) => reservation.memberId === member.id)
    .map((reservation) => {
      const view = reservationView(state, reservation);
      return {
        reservationId: reservation.id,
        toolId: reservation.toolId,
        toolName: toolName(reservation.toolId),
        position: view.position,
        holdUntil: view.holdUntil,
      };
    });

  // In the order the tools came back; loans that cost nothing are left out.
  const fees = theirs
    .filter((loan) => loan.returnedOn !== null && (loan.feeCents ?? 0) > 0)
    .sort((a, b) => (a.returnedOn < b.returnedOn ? -1 : a.returnedOn > b.returnedOn ? 1 : 0))
    .map((loan) => ({
      loanId: loan.id,
      toolId: loan.toolId,
      toolName: toolName(loan.toolId),
      returnedOn: loan.returnedOn,
      feeCents: loan.feeCents,
    }));

  const payments = state.payments
    .filter((payment) => payment.memberId === member.id)
    .map((payment) => ({ id: payment.id, paidOn: payment.paidOn, amountCents: payment.amountCents }));

  return {
    member: { id: member.id, name: member.name },
    asOf: today,
    loans,
    reservations,
    fees,
    payments,
    owedCents: standing.owedCents,
    accruingCents: loans.reduce((sum, loan) => sum + loan.feeCents, 0),
    suspended: standing.suspended,
    suspendedUntil: standing.suspendedUntil,
  };
}
