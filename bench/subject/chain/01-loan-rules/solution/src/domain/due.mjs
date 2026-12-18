import { addDays, isSunday } from '../dates.mjs';

// Due dates. Every place that gives a loan a due date goes through here, so
// the Sunday rule cannot be forgotten.

// The shed is closed on Sundays: nothing is ever due on a Sunday, it moves to
// the Monday after.
export function nextOpenDay(date) {
  return isSunday(date) ? addDays(date, 1) : date;
}

// The day a tool of this category is due when its loan period starts on `from`.
export function dueDate(config, category, from) {
  return nextOpenDay(addDays(from, config.categories[category].loanDays));
}
