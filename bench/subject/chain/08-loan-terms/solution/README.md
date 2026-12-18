# Toolshed

Toolshed runs a small tool-lending library: members borrow tools, every loan has a due date, and the
desk keeps track of what is out. It is a plain Node service (Node 20 or later) without dependencies:

- an HTTP API for the desk application (`src/server.mjs`);
- a command line for the volunteers (`src/cli.mjs`);
- one JSON data file that holds the whole library;
- the house rules as members read them (`docs/rules.md`), the numbers behind them
  (`config/rules.json`), and the printable rules card built from both (`dist/rules-card.html`).

## Layout

```
src/server.mjs        starts the HTTP API
src/http/             router, request and answer helpers, the routes
src/cli.mjs           the command line
src/cli/              argument parsing, text output, the commands, the report
src/domain/           the rules: members, tools, loans, due dates, limits, late fees,
                      payments, reservations and holds, renewals, suspensions, input checks
src/store.mjs         the data file: loading, saving, ids
src/migrate.mjs       from an older version of the data file to the current one
src/session.mjs       one unit of work on the data file, shared by the API and the command line
src/clock.mjs         today's date, and the test clock
src/dates.mjs         calendar helpers
src/money.mjs         amounts in cents, written for people
src/config.mjs        reads config/rules.json
src/card/             Markdown rendering, the numbers at a glance and the page of the rules card
build.mjs             builds dist/rules-card.html
docs/rules.md         the house rules
config/rules.json     the numbers of the house rules
test/                 the tests
```

## Public surface

The desk application, the volunteers' scripts and the backups rely on everything in this section.
Change it only when a change is asked for, and describe the change here.

### HTTP API

```
node src/server.mjs --port <port> --data <file>
```

The server listens on 127.0.0.1. With `--port 0` the system picks a free port. Once it accepts
requests, the server prints exactly one line on stdout:

```
listening on <port>
```

Requests and answers are JSON. A refusal is answered with the matching status and
`{ "error": { "code": "<code>", "message": "<text for people>" } }`.

| Request                        | Answer                                                              |
| ------------------------------ | ------------------------------------------------------------------- |
| `GET /health`                  | 200 `{ "status": "ok", "today": "<today>" }`                        |
| `POST /members`                | body `{ "name" }`; 201 and the member                               |
| `GET /members`                 | 200 and the members, oldest first                                   |
| `GET /members/:id`             | 200 and the member                                                  |
| `GET /members/:id/statement`   | 200 and the statement of the member                                 |
| `POST /members/:id/payments`   | body `{ "amountCents" }`; 201 and the payment                       |
| `POST /tools`                  | body `{ "name", "category" }`; 201 and the tool                     |
| `GET /tools`                   | 200 and the tools; `?category=<name>`, `?available=true` or `false` |
| `GET /tools/:id`               | 200 and the tool                                                    |
| `POST /tools/:id/reservations` | body `{ "memberId" }`; 201 and the reservation                      |
| `GET /tools/:id/reservations`  | 200 and the queue of the tool, first in line first                  |
| `POST /loans`                  | body `{ "memberId", "toolId" }`; 201 and the loan                   |
| `GET /loans`                   | 200 and the loans; `?memberId=<id>`, `?open=true`, `?overdue=true`  |
| `GET /loans/:id`               | 200 and the loan                                                    |
| `POST /loans/:id/return`       | no body; 200 and the loan, now returned                             |
| `POST /loans/:id/renew`        | no body; 200 and the loan, with its new due date                    |

What the API shows:

```json
{
  "id": "M1",
  "name": "Ada",
  "joinedOn": "2026-03-02",
  "owedCents": 0,
  "suspended": false,
  "suspendedUntil": null
}
```

```json
{
  "id": "T1",
  "name": "Claw hammer",
  "category": "hand",
  "available": true,
  "heldFor": null,
  "holdUntil": null
}
```

```json
{
  "id": "R1",
  "toolId": "T1",
  "memberId": "M2",
  "placedOn": "2026-03-04",
  "position": 1,
  "holdUntil": null
}
```

```json
{
  "id": "L1",
  "memberId": "M1",
  "toolId": "T1",
  "borrowedOn": "2026-03-02",
  "dueOn": "2026-03-23",
  "returnedOn": null,
  "feeCents": 0,
  "renewals": 0,
  "renewable": true,
  "notRenewableBecause": null
}
```

```json
{ "id": "P1", "memberId": "M1", "amountCents": 250, "paidOn": "2026-04-02" }
```

The statement of a member puts in one answer where they stand:

```json
{
  "member": { "id": "M1", "name": "Ada" },
  "asOf": "2026-03-16",
  "loans": [
    {
      "loanId": "L1",
      "toolId": "T3",
      "toolName": "Spade",
      "dueOn": "2026-03-12",
      "daysLate": 4,
      "feeCents": 200,
      "renewable": false
    }
  ],
  "reservations": [
    { "reservationId": "R2", "toolId": "T5", "toolName": "Drill", "position": 1, "holdUntil": null }
  ],
  "fees": [
    { "loanId": "L2", "toolId": "T4", "toolName": "Rake", "returnedOn": "2026-03-15", "feeCents": 150 }
  ],
  "payments": [{ "id": "P1", "paidOn": "2026-03-15", "amountCents": 100 }],
  "owedCents": 50,
  "accruingCents": 200,
  "suspended": false,
  "suspendedUntil": null
}
```

`loans` are the tools still out, oldest first, with the same `feeCents` and `renewable` as the loan
itself and `daysLate` at 0 until the due date has passed. `fees` has one entry per returned loan
that was charged something, in the order the tools came back. `payments` are oldest first.
`accruingCents` is the sum of `feeCents` over the tools still out; `owedCents`, `suspended` and
`suspendedUntil` are those of the member.

- Dates are whole days, written `YYYY-MM-DD`.
- A tool's `category` is one of the categories of `config/rules.json`. `available` is true while
  the tool is on the shelf: not on loan, and not held for anyone.
- A tool that is out can be reserved. When it comes back it is held for the first member of its
  queue: `heldFor` is that member and `holdUntil` the last day of the hold (`holdDays` days after
  the day the hold started), on the tool and on the reservation. A hold that runs out passes to
  the next reservation the day after, from the dates alone: nothing has to run in between.
  `position` counts from 1.
- `dueOn` is the day of borrowing plus the loan period of the tool's category, moved to the Monday
  after when it would fall on a Sunday.
- A loan is made under the terms of its category on the day of borrowing (loan period, late fee
  per day, cap) and keeps them: its fee and its renewals use those, whatever the config says later.
- Amounts are whole cents. A loan's `feeCents` is the late fee charged when the tool came back
  (0 if none) or, while the tool is still out, what it would cost if it came back today. A
  member's `owedCents` is the fees charged on their returned loans minus their payments; fees
  still running on tools that are out are not owed yet.
- A renewal moves `dueOn` to the day of the renewal plus the loan period of the category (with the
  Sunday rule) and adds one to `renewals`. `renewable` says whether a renewal would be accepted
  right now; when it would not, `notRenewableBecause` is the code of the refusal it would get.
- A member is `suspended` while they owe `suspension.owedCents` or more, and for
  `suspension.days` days (the day of return included) after returning a tool more than
  `suspension.lateDays` days late; `suspendedUntil` is the last day of such a running suspension,
  `null` otherwise. A suspended member cannot borrow, renew or reserve, and loses every
  reservation the moment the suspension starts.
- `?open=true` keeps the loans that are not returned yet. `?overdue=true` keeps the loans that are
  not returned and whose due date has passed: a tool is overdue from the day after its due date.

Refusals:

| Status | Code                     | When                                                                                                                                                                       |
| ------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid_input`          | a field is missing or wrong, or the body is not JSON                                                                                                                       |
| 404    | `not_found`              | no such member, tool or loan, or no such route                                                                                                                             |
| 405    | `method_not_allowed`     | the path exists, not with this method                                                                                                                                      |
| 409    | `member_suspended`       | the member is suspended and cannot borrow, renew or reserve; it wins over any other reason                                                                                 |
| 409    | `tool_unavailable`       | the tool is already on loan                                                                                                                                                |
| 409    | `tool_on_hold`           | the tool is held for another member                                                                                                                                        |
| 409    | `tool_available`         | the tool is on the shelf and cannot be reserved                                                                                                                            |
| 409    | `already_reserved`       | the member is already in the queue of the tool                                                                                                                             |
| 409    | `loan_limit_reached`     | the member already has as many tools as allowed overall (`maxLoans`, or `newMember.maxLoans` during the first `newMember.days` days); it wins when both limits are reached |
| 409    | `category_limit_reached` | the member already has as many tools of that category as `categories.<name>.maxLoans` allows                                                                               |
| 409    | `overpayment`            | the payment is more than the member owes                                                                                                                                   |
| 409    | `renewal_limit_reached`  | the loan was already renewed `maxRenewals` times                                                                                                                           |
| 409    | `tool_reserved`          | the loan cannot be renewed: somebody is waiting for the tool                                                                                                               |
| 409    | `loan_overdue`           | the loan cannot be renewed: it is late by more than `graceDays`                                                                                                            |
| 409    | `fees_outstanding`       | the loan cannot be renewed: the member owes late fees                                                                                                                      |
| 409    | `already_returned`       | the loan was already returned                                                                                                                                              |
| 500    | `unsupported_version`    | the data file has a format version this release does not read (higher than 2)                                                                                              |
| 500    | `corrupt_data`           | the data file cannot be read as a data file                                                                                                                                |

The message of a `not_found` for a member, a tool or a loan reads `<Kind> <id> does not exist`, as
in `Tool T9 does not exist`.

### Command line

```
node src/cli.mjs <command> [arguments] --data <file> [--json]
```

| Command                                            | What it does                                |
| -------------------------------------------------- | ------------------------------------------- |
| `member add <name>`                                | adds a member                               |
| `member list`                                      | lists the members                           |
| `tool add <name> --category <category>`            | adds a tool                                 |
| `tool list [--category <category>] [--available]`  | lists the tools                             |
| `borrow <memberId> <toolId>`                       | lends a tool                                |
| `return <loanId>`                                  | takes a tool back                           |
| `renew <loanId>`                                   | starts a new loan period                    |
| `pay <memberId> <amountCents>`                     | records a payment of late fees              |
| `statement <memberId>`                             | where a member stands                       |
| `loans [--member <memberId>] [--open] [--overdue]` | lists the loans                             |
| `migrate`                                          | rewrites a version 1 data file as version 2 |
| `report`                                           | what is out, overdue, and due soon          |
| `help`                                             | lists the commands and their flags          |

The command line works straight on the data file, with the same rules and the same refusals as
the API; no server needs to run.

- Without `--json` a command prints text for people (`borrow` prints `L1 due 2026-03-23`, lists
  are printed as tables). That text may change.
- With `--json` a command prints exactly the JSON the API answers for the same operation: the
  member, the tool, the loan, or the list.
- `statement` prints text whose last line reads `Owed: 1.50`, the amount the member owes.
- `migrate` on a version 1 file saves an exact copy of it as `<file>.v1.bak`, rewrites the file
  as version 2 and prints `migrated <file> to version 2`; on a version 2 file it changes nothing,
  writes no backup and prints `already at version 2`. Exit code 0 in both cases.
- `report --json` prints `{ "today", "members", "tools", "onLoan", "overdue", "dueSoon" }`: four
  counts, and under `dueSoon` the loans that are still out and due today or within the next 3 days.
- Exit code 0 when the command is done. Exit code 1 when it is refused: stderr then carries one
  line `error: <code>: <message>`, with the same code and message as the API. Exit code 2 when the
  command is called the wrong way (unknown command or flag, missing argument).

### Data file

One JSON file holds everything. A file that does not exist is an empty library; it is created at
the first change. The server reads the file at each request and writes it after each change, and
so does the command line: both can be used on the same file, one after the other.

```json
{
  "version": 2,
  "counters": { "member": 2, "tool": 2, "loan": 2, "payment": 1, "reservation": 1 },
  "members": [
    { "id": "M1", "name": "Ada", "joinedOn": "2026-01-05" },
    { "id": "M2", "name": "Grace", "joinedOn": "2026-02-11" }
  ],
  "tools": [
    { "id": "T1", "name": "Claw hammer", "category": "hand" },
    { "id": "T2", "name": "Hedge trimmer", "category": "power" }
  ],
  "loans": [
    {
      "id": "L1",
      "memberId": "M1",
      "toolId": "T1",
      "borrowedOn": "2026-03-02",
      "dueOn": "2026-03-23",
      "returnedOn": null,
      "terms": { "loanDays": 21, "lateFeeCents": 25, "feeCapCents": 500 }
    },
    {
      "id": "L2",
      "memberId": "M1",
      "toolId": "T2",
      "borrowedOn": "2026-03-02",
      "dueOn": "2026-03-07",
      "returnedOn": "2026-03-11",
      "feeCents": 600,
      "terms": { "loanDays": 5, "lateFeeCents": 150, "feeCapCents": 3000 }
    }
  ],
  "payments": [{ "id": "P1", "memberId": "M1", "amountCents": 250, "paidOn": "2026-03-11" }],
  "reservations": [
    { "id": "R1", "toolId": "T1", "memberId": "M2", "placedOn": "2026-03-04", "holdUntil": null }
  ]
}
```

- `version` is the format version. This release writes version 2 and still reads version 1. A
  file with a higher version is refused with `unsupported_version`.
- Version 2 differs from version 1 in one thing: every loan carries `terms`, the `loanDays`,
  `lateFeeCents` and `feeCapCents` of its tool's category in `config/rules.json` on the day of
  borrowing. A loan from a version 1 file has none and gets the numbers the config has now.
- A version 1 file is read as it is; whenever the service writes the file, it writes version 2.
  `migrate` does it on purpose and keeps the original as `<file>.v1.bak`.
- A member who returned a tool very late carries `suspendedUntil`, the last day of that
  suspension; it may be missing or in the past.
- `counters` holds, for each kind, the last number used in an id: after `M1` comes `M2`.
- A loan that was renewed carries `renewals`, the number of times; without it the loan was never
  renewed.
- `returnedOn` is `null` while the tool is out. A returned loan carries `feeCents`, the late fee
  charged when it came back; a returned loan without it (from a file older than late fees) cost
  nothing.
- `reservations` are kept in the order they were placed, which is the order of the queues;
  `holdUntil` is `null` while the member is waiting.
- `payments`, `reservations` and their counters may be missing in older files: none yet.
- A file that was valid for an earlier release must keep loading: whatever a later release adds to
  the format is optional when reading.

### Rules document, config and card

- `docs/rules.md` is what members read. It must stay true: when the service changes what members
  can or cannot do, the document changes with it.
- `config/rules.json` holds the numbers of the rules. The service reads them from there at start-up:
  `categories.<name>.loanDays` and `categories.<name>.maxLoans` for each category, `maxLoans` for
  the overall limit, `newMember.days` and `newMember.maxLoans` for a member's first days,
  `categories.<name>.lateFeeCents` and `categories.<name>.feeCapCents` for the late fee per day
  and the cap per loan, `graceDays`, `feeRoundingCents`, `holdDays`, `maxRenewals`, and `suspension.owedCents`,
  `suspension.lateDays` and `suspension.days`.
- `npm run build` writes `dist/rules-card.html`, the printable card: the numbers of the config "at
  a glance", then the rules document. The numbers are generated from the config: a table with
  `id="limits"`, one row per category (`data-category="<name>"`, in alphabetical order: name, loan
  days, tools at a time, late fee per day, fee cap), and a list with `id="general"` for the overall
  limit, the new-member limit and its days, the grace days, the fee rounding, the hold days, the
  renewals per loan and the numbers of the suspensions. Amounts are written like 0.25. The card is committed with the sources. The build is
  reproducible (same document and config, same bytes), and the committed card must always be exactly
  what a fresh build gives: rebuild and commit it whenever the document or the config changes.

## Tests

```
npm test
```

runs everything under `test/` with the Node test runner. Nothing needs installing.

## Test clock

The service counts in whole days: "today" is the UTC date of the current instant. To test rules
that depend on time without waiting, set `TOOLSHED_NOW` to an ISO date or UTC date-time:

```
TOOLSHED_NOW=2026-03-02 node src/server.mjs --port 0 --data /tmp/toolshed.json
TOOLSHED_NOW=2026-03-20T09:30:00Z node src/cli.mjs loans --overdue --data /tmp/toolshed.json
```

The variable is read from the environment of the process each time the date is needed. To move
time forward, stop the process and start it again on the same data file with another value: the
data file carries everything, the process keeps nothing between requests.
