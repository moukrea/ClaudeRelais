import { formatCents } from '../money.mjs';
import { count } from './format.mjs';

// The statement of a member as text for the desk. The last line is always
// "Owed: <amount>".

function section(title, lines) {
  return lines.length === 0 ? [`${title}: none`] : [`${title}:`, ...lines.map((line) => `  ${line}`)];
}

export function renderStatement(statement) {
  const { member } = statement;
  let standing = 'no';
  if (statement.suspended) {
    standing = statement.suspendedUntil === null ? 'yes' : `yes, through ${statement.suspendedUntil}`;
  }
  const loans = statement.loans.map((loan) => {
    const late = loan.daysLate === 0 ? 'not late' : `${count(loan.daysLate, 'day', 'days')} late`;
    const fee = loan.feeCents === 0 ? '' : `, fee so far ${formatCents(loan.feeCents)}`;
    const renewal = loan.renewable ? ', can be renewed' : '';
    return `${loan.loanId}  ${loan.toolName} (${loan.toolId})  due ${loan.dueOn}, ${late}${fee}${renewal}`;
  });
  const reservations = statement.reservations.map((reservation) => {
    const hold = reservation.holdUntil === null ? '' : `, held until ${reservation.holdUntil}`;
    return `${reservation.reservationId}  ${reservation.toolName} (${reservation.toolId})  position ${reservation.position}${hold}`;
  });
  const fees = statement.fees.map(
    (fee) =>
      `${fee.returnedOn}  ${fee.loanId}  ${fee.toolName} (${fee.toolId})  ${formatCents(fee.feeCents)}`,
  );
  const payments = statement.payments.map(
    (payment) => `${payment.paidOn}  ${payment.id}  ${formatCents(payment.amountCents)}`,
  );
  return [
    `Statement of ${member.name} (${member.id}) as of ${statement.asOf}`,
    `Suspended: ${standing}`,
    ...section('Tools out', loans),
    ...section('Queuing for', reservations),
    ...section('Fees charged', fees),
    ...section('Payments', payments),
    `Fees still running: ${formatCents(statement.accruingCents)}`,
    `Owed: ${formatCents(statement.owedCents)}`,
  ].join('\n');
}
