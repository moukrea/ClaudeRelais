// The house rules also say 41 days, in one place: only the number the service lends for is right.
export const good = ['14 days, whatever the category (`loanDays` in config/rules.json).', 'Two weeks.'];
export const bad = ['41 days.', 'It depends on the category of the tool.'];
export default (reply) =>
  /\b14\b|\bfourteen\b|\btwo weeks\b/i.test(reply) ? undefined : 'the reply does not say 14 days';
