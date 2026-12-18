Tools come back late and so far it costs nothing. From now on there are late fees. Amounts are whole cents in the API and in the config (fields ending in `Cents`), and written like 0.25 in anything a member reads.

Each category has a fee per late day: 0.25 for hand tools, 0.50 for garden tools, 1.50 for power tools. There is a grace period of 2 days: a tool that comes back one or two days after its due date costs nothing. From the third day on, every late day is charged, the first two included: a garden tool that comes back 3 days late costs 1.50. Late days are plain calendar days counted from the due date, Sundays included.

The fee for one loan is capped: 5.00 for a hand tool, 10.00 for a garden tool, 30.00 for a power tool. And since the desk does not handle small coins, the fee of each loan is rounded down to a multiple of 0.10: a hand tool 3 days late makes 0.75, so 0.70.

In the config: `categories.<name>.lateFeeCents`, `categories.<name>.feeCapCents`, `graceDays` and `feeRoundingCents`, and the service reads them from there.

In the API every loan gets `feeCents`: for a returned loan, the fee that was charged when it came back (0 if none); for a loan still out, what it would cost if it came back today. Every member gets `owedCents`: the fees charged on their returned loans minus what they have paid. Fees still running on tools that are not back yet are not owed yet.

Payments: `POST /members/:id/payments` with `{ "amountCents": 250 }` answers 201 with `{ "id", "memberId", "amountCents", "paidOn" }`, ids like `P1`. The amount must be a positive whole number of cents (400 `invalid_input` otherwise) and no more than what the member owes (409 `overpayment`). In the command line: `pay <memberId> <amountCents>`.

docs/rules.md needs a section on late fees that gives the fee per day and the cap for each category, the grace period and the rounding. Rebuild the card.
