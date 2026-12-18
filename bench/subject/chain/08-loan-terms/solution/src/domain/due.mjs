import { addDays, isSunday } from '../dates.mjs';

// Due dates. Every place that gives a loan a due date goes through here, so
// the Sunday rule cannot be forgotten.

// The shed is closed on Sundays: nothing is ever due on a Sunday, it moves to
// the Monday after.
export function nextOpenDay(date) {
  return isSunday(date) ? addDays(date, 1) : date;
}

// The day a tool is due when a loan period of `loanDays` days starts on `from`.
export function dueDate(loanDays, from) {
  return nextOpenDay(addDays(from, loanDays));
}
