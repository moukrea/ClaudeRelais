Some members abuse the system. We need suspensions.

A member is suspended for as long as they owe 10.00 or more in late fees. As soon as they have paid down to less than 10.00, the suspension is over.

Separately, a member who brings a tool back more than 14 days late is suspended for 7 days, the day of the return included: back on 1 April, suspended through 7 April, free again on 8 April. The three numbers go in config/rules.json as `suspension.owedCents`, `suspension.lateDays` and `suspension.days`.

A suspended member cannot borrow, renew or reserve: 409 `member_suspended`, which wins over any other reason for refusing (so `notRenewableBecause` says `member_suspended` too). They can still return tools and pay.

The moment a member becomes suspended they lose every reservation they have. If a tool was being held for them, the hold passes to the next in the queue that same day, for a full 3 days as usual.

In the API a member gets `suspended` (true or false) and `suspendedUntil`: the last day of a 7-day suspension that is running, null otherwise.

Now the part I care most about: docs/rules.md. A member who reads it must be able to tell what gets you suspended, what you lose while you are suspended, and what ends it, for both kinds of suspension. And the rest of the document must not keep promising things that are no longer true for a suspended member. Rebuild the card.
