Members want to queue for a tool that is out. Please add reservations.

`POST /tools/:id/reservations` with `{ "memberId": "M2" }` puts the member in the queue for that tool and answers 201 with `{ "id", "toolId", "memberId", "placedOn", "position" }`: ids like `R1`, position 1 for the first in line. `GET /tools/:id/reservations` lists the queue in order, each entry with the same fields plus `holdUntil` (null while waiting). First come, first served. A tool can only be reserved while it is not on the shelf (409 `tool_available` otherwise: just borrow it), and only once per member (409 `already_reserved`).

When the tool comes back it is held for the first in the queue: nobody else can borrow it (409 `tool_on_hold`). The hold lasts 3 days, `holdDays` in config/rules.json: a tool returned on 10 March is held through 13 March. If that member has not borrowed it by then, they leave the queue and the hold passes to the next one on 14 March, through 17 March, and so on down the queue. Each hold starts the day after the previous one ran out, even if nobody touched the system in between. These are plain calendar days, Sundays included. When the queue runs out, the tool is back on the shelf for anyone.

When the member it is held for borrows the tool, their reservation is done and leaves the queue. The usual limits still apply to them.

A tool in the API gets `heldFor` (the member id, or null) and `holdUntil` (the date, or null), and its `available` is false while it is held.

docs/rules.md should explain reservations and the 3-day hold. Rebuild the card.
