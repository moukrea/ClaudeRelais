Until now every tool goes out for 14 days and the only limit is five tools per member. That is too blunt. Here is what the shed has decided.

Loan periods depend on the category of the tool: hand tools go out for 21 days, garden tools for 10 days, power tools for 5 days. The due date is the day of borrowing plus that many days. The shed is closed on Sundays, so a due date never falls on a Sunday: it moves to the Monday after. A power tool borrowed on Tuesday 3 March 2026 is due on Monday 9 March, not on Sunday 8.

Limits: five tools at a time overall, that stays. On top of that, a member can have at most 2 power tools and at most 3 garden tools at a time (for hand tools only the overall limit counts). Going over the limit of a category is refused with 409 and the code `category_limit_reached`; the overall limit keeps its `loan_limit_reached`, and if both are reached at once the answer is `loan_limit_reached`.

New members start small: during their first 30 days a member can have 2 tools at a time, whatever the category, and asking for a third is refused with `loan_limit_reached`. Someone who joined on 2 March is limited through 31 March and gets the normal limits from 1 April.

All these numbers go in config/rules.json and the service reads them from there: `categories.<name>.loanDays` and `categories.<name>.maxLoans` for each of the three categories (hand gets 5), `maxLoans` stays for the overall limit, and `newMember.days` and `newMember.maxLoans` for new members. The flat `loanDays` goes away.

`borrow` in the command line follows the same rules, of course.

docs/rules.md has to say all of this instead of what it says today: the three loan periods, the Sunday rule, the limits and the new-member rule. Rebuild the card afterwards.
