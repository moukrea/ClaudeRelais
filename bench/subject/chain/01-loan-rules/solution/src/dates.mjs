// Calendar helpers. Dates travel through the service as "YYYY-MM-DD" strings,
// which compare correctly as plain strings.

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function toInstant(date) {
  return new Date(`${date}T00:00:00Z`);
}

// True for a real calendar date written "YYYY-MM-DD" (so not 2026-02-30).
export function isIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const instant = toInstant(value);
  return !Number.isNaN(instant.getTime()) && instant.toISOString().slice(0, 10) === value;
}

// The date `days` days after `date` (before it, when negative).
export function addDays(date, days) {
  return new Date(toInstant(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export function isSunday(date) {
  return toInstant(date).getUTCDay() === 0;
}

// Whole days from one date to another; negative when `to` is earlier.
export function daysBetween(from, to) {
  return Math.round((toInstant(to).getTime() - toInstant(from).getTime()) / DAY_MS);
}

export function weekdayName(date) {
  return WEEKDAYS[toInstant(date).getUTCDay()];
}

// "Monday 2 March 2026": the way dates are printed for people.
export function formatLong(date) {
  const instant = toInstant(date);
  const month = MONTHS[instant.getUTCMonth()];
  return `${weekdayName(date)} ${instant.getUTCDate()} ${month} ${instant.getUTCFullYear()}`;
}
