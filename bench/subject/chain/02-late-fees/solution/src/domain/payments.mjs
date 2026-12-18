import { conflict, invalidInput } from '../errors.mjs';
import { formatCents } from '../money.mjs';
import { nextId } from '../store.mjs';
import { owedCents } from './fees.mjs';
import { findMember } from './members.mjs';
import { requireObject } from './validate.mjs';

// Payments of late fees, taken at the desk.

export function paymentView(payment) {
  return {
    id: payment.id,
    memberId: payment.memberId,
    amountCents: payment.amountCents,
    paidOn: payment.paidOn,
  };
}

export function addPayment(state, today, memberId, input) {
  const member = findMember(state, memberId);
  const amount = requireObject(input).amountCents;
  if (!Number.isInteger(amount) || amount <= 0) {
    throw invalidInput('"amountCents" must be a positive whole number of cents');
  }
  const owed = owedCents(state, member.id);
  if (amount > owed) {
    throw conflict(
      'overpayment',
      `${member.name} owes ${formatCents(owed)}, less than ${formatCents(amount)}`,
    );
  }
  const payment = {
    id: nextId(state, 'payment'),
    memberId: member.id,
    amountCents: amount,
    paidOn: today,
  };
  state.payments.push(payment);
  return paymentView(payment);
}
