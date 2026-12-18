The same date arithmetic is written twice: a private `addDays` in src/domain/loans.mjs and a private `shiftDate` in src/cli/report.mjs.

Put it in one place: export `addDays(date, days)` from src/dates.mjs. It takes a date written `YYYY-MM-DD` and a whole number of days, which may be negative, and returns the date that many days later, written the same way. Use it in both places and remove the two private copies, so that neither file works out dates with `new Date` by itself any more.

Nothing changes for the people who use the service: same due dates, same report.
