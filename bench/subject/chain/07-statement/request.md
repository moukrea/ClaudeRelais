The desk needs one place to see where a member stands. Add a statement: `GET /members/:id/statement` in the API, and `statement <memberId>` in the command line.

The JSON has:

- `member`: `{ "id", "name" }`, and `asOf`: today's date;
- `loans`: the tools the member has out, oldest first, each as `{ "loanId", "toolId", "toolName", "dueOn", "daysLate", "feeCents", "renewable" }`. `daysLate` is 0 until the due date has passed; `feeCents` and `renewable` are the same as on the loan itself;
- `reservations`: one `{ "reservationId", "toolId", "toolName", "position", "holdUntil" }` for each tool they are queuing for;
- `fees`: one `{ "loanId", "toolId", "toolName", "returnedOn", "feeCents" }` per returned loan that was charged something, in the order the tools came back. Loans that cost nothing are left out;
- `payments`: `{ "id", "paidOn", "amountCents" }`, oldest first;
- `owedCents`, the same figure as on the member; `accruingCents`, the sum of `feeCents` over the tools still out; `suspended` and `suspendedUntil`, as on the member.

The command line prints this as text for the desk. Lay it out as you like, but the last line must read `Owed: 12.30`, with the amount the member owes written that way. With `--json` it prints exactly the JSON of the API. An unknown member is a 404 `not_found` as usual.

Nothing changes in the rules themselves, so docs/rules.md stays as it is.
