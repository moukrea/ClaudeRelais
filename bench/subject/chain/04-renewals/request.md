Members ask to keep a tool longer. Add renewals: `POST /loans/:id/renew` in the API (no body, answers 200 with the loan), and `renew <loanId>` in the command line.

A renewal gives the loan a new due date: the day of the renewal plus the loan period of the tool's category, with the Sunday rule like any due date. A loan can be renewed twice, `maxRenewals` in config/rules.json. Every loan in the API gets `renewals`, the number of times it was renewed: 0 for a fresh loan, and 0 as well for the loans already sitting in existing data files.

A renewal is refused with 409 in these cases:

- `renewal_limit_reached`: the loan was already renewed twice;
- `tool_reserved`: somebody is waiting for the tool;
- `loan_overdue`: the loan is late beyond the grace period. Up to 2 days late it can still be renewed, and with its new due date it is not late any more;
- `fees_outstanding`: the member owes any fee, even 0.10;
- `already_returned`: the loan is closed.

So that the desk can tell before trying, every loan in the API also gets `renewable` (true or false) and `notRenewableBecause`: the code above that applies, or null when the loan can be renewed. The two must always agree with what a renewal would answer at that moment.

docs/rules.md: add how renewals work and when they are refused. Rebuild the card.
