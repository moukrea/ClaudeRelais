import { addDays } from '../dates.mjs';
import { conflict } from '../errors.mjs';
import { formatCents } from '../money.mjs';
import { owedCents } from './fees.mjs';

// Suspensions. A member is suspended
//
//   - as long as they owe `suspension.owedCents` or more: nothing is stored
//     for this one, it follows what they owe and ends with a payment;
//   - for `suspension.days` days, the day of return included, after bringing a
//     tool back more than `suspension.lateDays` days late: the last day is
//     stored on the member as `suspendedUntil`.
//
// A suspended member cannot borrow, renew or reserve.

// The last day of a suspension for a late return that is still running, or null.
export function suspendedUntil(member, today) {
  const until = member.suspendedUntil ?? null;
  return until !== null && until >= today ? until : null;
}

export function owesTooMuch(state, config, member) {
  return owedCents(state, member.id) >= config.suspension.owedCents;
}

export function isSuspended(state, config, today, member) {
  return owesTooMuch(state, config, member) || suspendedUntil(member, today) !== null;
}

// A tool came back `late` days late today.
export function noteLateReturn(config, member, today, late) {
  if (late <= config.suspension.lateDays) return;
  const until = addDays(today, config.suspension.days - 1);
  if (
    member.suspendedUntil === undefined ||
    member.suspendedUntil === null ||
    member.suspendedUntil < until
  ) {
    member.suspendedUntil = until;
  }
}

export function refuseIfSuspended(state, config, today, member) {
  if (!isSuspended(state, config, today, member)) return;
  const until = suspendedUntil(member, today);
  const reasons = [];
  if (owesTooMuch(state, config, member)) {
    reasons.push(`owes ${formatCents(owedCents(state, member.id))} in late fees`);
  }
  if (until !== null) reasons.push(`brought a tool back very late (suspended through ${until})`);
  throw conflict('member_suspended', `${member.name} is suspended: ${reasons.join(', and ')}`);
}
