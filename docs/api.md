# HTTP API

The command line, the dashboard and the Questions window all talk to a Relais store through one HTTP API. A script can use it too: to create tickets, work one by hand, answer a question or import a history.

This page describes **version 1** of that API.

## Stability

`GET /api/health` answers `{"ok":true,"version":1}`.

Everything on this page is the contract of version 1: the routes, the fields, the limits and the status codes.

- A change that removes or renames a route or a field, lowers a limit or changes a status code raises `version` and ships in a major release.
- New routes, new actions, new optional fields and higher limits keep the version. Ignore the fields you do not know.
- Error messages are written for people and may be reworded. Rely on the status code.
- The routes listed under [Not covered](#not-covered) may change in any release.

The local store and the Cloudflare store pass the same contract test, `tests/contract.mjs`. A test also checks that this page names every ticket action the store accepts.

## Reach the API

| Store               | Address                                                              |
| ------------------- | -------------------------------------------------------------------- |
| Local (SQLite)      | `claude-relais dashboard --port 8788` serves `http://127.0.0.1:8788` |
| Shared (Cloudflare) | The address of the Worker, the one given to `claude-relais login`    |

Sign each request with the token of a linked device. It is the `token` field of `profile.json` in the profile folder, by default `~/.local/state/claude-relais/profiles/NAME/`. The token gives the full rights of the account: keep it out of logs and tickets.

```sh
TOKEN=$(jq -r .token ~/.local/state/claude-relais/profiles/local/profile.json)
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8788/api/me
```

- Only `GET` and `POST` exist.
- A `POST` carries a JSON object with `Content-Type: application/json`, of 196,608 bytes at most (1,500,000 for an attachment, 4,194,304 for an import).
- Leave the `Origin` header out. When present, it must be the address of the store.
- Answers are JSON. An error is `{"error":"message"}`.
- Text is trimmed and must not hold control characters. Unless a limit is given, a text field takes 1 to 180 characters.
- The ID of a project or an account takes 1 to 48 characters: lower-case letters, digits, `.`, `_` and `-`, with a letter or a digit first.

| Status | Meaning                                                                 |
| ------ | ----------------------------------------------------------------------- |
| 200    | Done                                                                    |
| 201    | Created (ticket, attachment)                                            |
| 400    | A field is missing, too long or not among the allowed values            |
| 401    | Token missing, expired or revoked                                       |
| 403    | The account or the device may not do this                               |
| 404    | Unknown route, ticket, project or action                                |
| 405    | Method other than `GET` or `POST`                                       |
| 409    | The ticket is not in the state this action needs, or its revision moved |
| 413    | Body too large                                                          |
| 415    | Body not sent as JSON, or attachment of an unknown type                 |
| 426    | `GET /api/live` asked without a WebSocket                               |
| 500    | Fault in the store                                                      |
| 503    | Live updates are not available                                          |

A browser session (cookie) reads the board. It may only `answer`, `approve` and `correct`, `launch` a `paused` ticket, and send the [files](#post-apiticketsidfiles) that go with an answer or a correction. A device token does everything its account may.

## Revisions

Each ticket has a revision number, `rev`. Every action sends the `rev` it read, and the answer carries the ticket with the next one. When someone else changed the ticket in between, the store answers 409 with `State changed. Refresh and retry.`: read the ticket again and decide again.

## A ticket

| Field                              | Content                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                               | `R-` followed by ten hexadecimal digits in upper case                                                                                                                                                                                                                                                                                            |
| `project`, `author`                | The project and the account that created the ticket                                                                                                                                                                                                                                                                                              |
| `rev`, `created`, `updated`        | Revision, and times in milliseconds                                                                                                                                                                                                                                                                                                              |
| `state`                            | `open`, `working`, `waiting`, `paused`, `review`, `approval`, `landing`, `delivered` or `retired`                                                                                                                                                                                                                                                |
| `title`, `criteria`, `topic`       | What is asked                                                                                                                                                                                                                                                                                                                                    |
| `origin`, `external`               | A key of your choice, and a reference in another tool                                                                                                                                                                                                                                                                                            |
| `proof`                            | `tests`, `regression`, `command`, `visual` or `report`                                                                                                                                                                                                                                                                                           |
| `route`, `risk`, `priority`        | `delegated`, `express` or `here` (done in the conversation), `low` or `high`, 1 to 3                                                                                                                                                                                                                                                             |
| `scope`, `depends`, `assignee`     | Paths, tickets to deliver first, and the account that may take it (`*` for anyone)                                                                                                                                                                                                                                                               |
| `conditions`                       | The milestone awaited from some of `depends`: `{"id":…,"stage":…}`                                                                                                                                                                                                                                                                               |
| `uses`                             | The projects whose interface the agent receives                                                                                                                                                                                                                                                                                                  |
| `design`, `keepTests`              | A design note given to the agent with the ticket, and `true` when the test files must stay as they are                                                                                                                                                                                                                                           |
| `bundle`, `step`, `steps`          | In a bundle: the ID of its last ticket, the position of this one and the number of tickets                                                                                                                                                                                                                                                       |
| `started`                          | `true` once a start was asked for, by `launch` or by `claim`. A ticket is `ready` only then                                                                                                                                                                                                                                                      |
| `offered`                          | `true` once someone has taken a ticket that was for anyone. `assignee` is then that account, and `*` again when the ticket is released or reopened                                                                                                                                                                                               |
| `model`, `effort`                  | The model and the effort of its agents, when the ticket names its own                                                                                                                                                                                                                                                                            |
| `claim`                            | Who works on it: `account`, `device`, `label`, `session`, `since`, `watched` when it was taken with `watch: true`, `managed`, and `manual` for work done by hand                                                                                                                                                                                 |
| `on`                               | The tickets not delivered yet that this one is built on, the nearest first. Set by `claim` and `submit`, dropped by `release`                                                                                                                                                                                                                    |
| `plan`, `planOK`                   | The plan, and whether a sensitive plan was approved                                                                                                                                                                                                                                                                                              |
| `point`                            | What waits for a person: `kind`, `text`, `choices`, for a question `recommendation`, `audience`, `media`, for an interrupted review or delivery `step`, `until` while a device watches a merge or is asked to go on, `holds` while it waits for the next ticket to land with it, and `with`, the ID of the ticket whose delivery brings it along |
| `questions`, `attempts`, `reviews` | Counters                                                                                                                                                                                                                                                                                                                                         |
| `lastAnswer`                       | The last answer or correction given                                                                                                                                                                                                                                                                                                              |
| `evidence`                         | The submitted result: `sha`, `base`, `files`, `gates`, `commands`, `summary`, `complete`, `assumptions`, `known`, `red`, `plain`, `inline`, `later`, `peers` and `report` as sent to `submit`, then `checkedAt`, `review` and `approval` (an account, or `auto:checks`, `auto:review`, `auto:report`)                                            |
| `findings`                         | What the agent saw that is not part of this ticket: 12 lines at most, numbered from 1 for `follow`                                                                                                                                                                                                                                               |
| `notBefore`                        | The time in milliseconds before which the ticket is not `ready`                                                                                                                                                                                                                                                                                  |
| `milestones`                       | What was recorded after the delivery: `stage`, `reference`, `by`, `at`                                                                                                                                                                                                                                                                           |
| `usage`                            | The use measured on the ticket: `requests`, `input`, `output`, `read`, `write5` and `write60` (cache written for five minutes or an hour), `peak` (tokens of the largest request), `usd` and `seconds`                                                                                                                                           |
| `costs`                            | What each step has cost: `requests` and `usd` under `patch`, `plan`, `worker` and `review`, and `waits`, the requests among them that only kept the cache during a command                                                                                                                                                                       |
| `delivery`, `link`                 | How it was delivered, and the address of the request on the Git host                                                                                                                                                                                                                                                                             |
| `ready`, `blocked`, `busy`         | Computed: a start was asked for and nothing holds it back, number of dependencies still awaited, project already full                                                                                                                                                                                                                            |
| `hidden`, `outside`                | Computed: the number of dependencies in projects you do not see, which `depends` leaves out, and the state of each: `pending`, `accepted`, `delivered` or `withdrawn`                                                                                                                                                                            |
| `withdrawn`                        | Computed: `true` when a dependency was retired                                                                                                                                                                                                                                                                                                   |
| `overlap`                          | Computed on an `open` ticket: the ID of one that an agent works on now, or that waits for the next with `point.holds`, and whose `scope` names the same files, or `null`                                                                                                                                                                         |
| `lastSeen`, `stale`                | Computed in `working`, `review` and `landing`, for a claim made with `watch: true`: the last sign of its device, and `true` after two minutes without one                                                                                                                                                                                        |

`point.kind` is `question`, `plan`, `delivery`, `forge`, `request`, `return`, `machine` or `pause`.

## Routes

### `GET /api/health`

No token. Answers `{"ok":true,"version":1}`.

### `GET /api/me`

Answers `{"actor":…,"projects":[…]}`: the account and device behind the token, and the projects it sees. Each project gives `id`, `name`, `summary`, `spaces`, `role` (`reader`, `member` or `manager`), `parallel` (tickets run at once), `questions` (questions a ticket may ask) and `approval` (`person` or `checks`). `chains` is `true` where a ticket may start from another one that is not delivered yet. `paused` is `true` while the [general pause](#post-apiadmin) is on, and absent otherwise.

### `GET /api/tickets`

Lists tickets, most recently changed first. Answers `{"tickets":[…],"total":n,"offset":n,"counts":{state:n}}`, with `next` while tickets remain.

| Parameter                                                       | Effect                                                                                                                                        |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `project` (repeatable), `space`                                 | Limit to projects or to a workspace                                                                                                           |
| `state`                                                         | States separated by commas, or `active` for all open ones                                                                                     |
| `q`                                                             | Words, each to be found in the ID, title, criteria, reference or topic. Under 300 characters, and the first 12 words count                    |
| `topic`, `risk`, `route`, `assignee`, `bundle`, `workspacePlan` | Exact value of the field                                                                                                                      |
| `mine`                                                          | Account that wrote, holds or is assigned the ticket                                                                                           |
| `inbox=1`, `findings=1`, `ready=1`                              | Waiting for a person, with findings, ready to start                                                                                           |
| `days`                                                          | Created in the last days, 1 to 3650                                                                                                           |
| `order=priority`                                                | By priority, then age                                                                                                                         |
| `limit`, `offset`                                               | Page of 1 to 100 tickets, 40 by default                                                                                                       |
| `after`                                                         | The `next` of the previous page. No ticket is skipped or repeated when others change meanwhile. With the default order only, without `offset` |
| `since`                                                         | Changed at or after this time, in milliseconds                                                                                                |

### `POST /api/tickets`

Creates a ticket. Answers 201 with `{"ticket":…,"events":[…]}`.

| Field        | Content                                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `project`    | Required. A project where the account is member or manager                                                                |
| `title`      | Required. 180 characters                                                                                                  |
| `criteria`   | Required. 24,000 characters                                                                                               |
| `origin`     | Required. 200 characters. Your own key for the ticket                                                                     |
| `proof`      | Required. `tests`, `regression`, `command`, `visual` or `report`                                                          |
| `scope`      | Up to 64 relative paths, `file` or `file:10-20`                                                                           |
| `topic`      | 100 characters, `General` by default                                                                                      |
| `route`      | `delegated` (default), `express` or `here`                                                                                |
| `risk`       | `low` (default) or `high`. Forced to `high` on sensitive paths                                                            |
| `priority`   | 1, 2 (default) or 3                                                                                                       |
| `depends`    | Up to 16 ticket IDs                                                                                                       |
| `conditions` | Up to 16 `{"id":…,"stage":…}`. Each names a ticket of `depends` and waits until it is `merged`, `published` or `deployed` |
| `uses`       | Up to 6 project IDs. The agent receives the interface each of them publishes for this project. 409 when one is missing    |
| `assignee`   | An account, or `*` for anyone. Your own account by default. Any other value takes a manager of the project                |
| `external`   | 240 characters                                                                                                            |
| `notBefore`  | A time in milliseconds. The ticket is not `ready` before it                                                               |
| `design`     | 4,000 characters                                                                                                          |
| `keepTests`  | `true` to forbid changes to tests. Not with `proof: "tests"`                                                              |
| `model`      | 128 characters. The model of its agents, in place of the one of the project                                               |
| `effort`     | `low`, `medium`, `high`, `xhigh` or `max`. Their effort, in place of the one of the project                               |

A `report` ticket changes no file: it is always `delegated`, `low` and outside a bundle.

### `GET /api/tickets/ID`

Answers `{"ticket":…,"events":[…]}` with the last 200 events (`rev`, `at`, `actor`, `device`, `action`, `detail`). `?before=REV` answers the 200 events before that revision. `files` lists what people joined to the events shown: `rev` of the event, `n`, `type`, `name` and `size`. `followups` maps the number of a finding to the ticket opened for it.

### `POST /api/tickets/ID/ACTION`

Changes one ticket. The body always carries `rev`. The answer is the same as `GET /api/tickets/ID`.

**Any account with rights on the ticket** (its author, its holder, a manager):

| Action    | Body                                                  | From state → to state                               | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ----------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `edit`    | Fields of a ticket                                    | `open`, `paused`                                    | Drops the plan and the evidence, and withdraws the start asked for. Changing only `priority`, `depends`, `conditions`, `notBefore`, `topic`, `external` or `assignee` keeps them. An empty `model` or `effort`, or `notBefore: 0`, removes it                                                                                                                                                                                                                                                      |
| `launch`  |                                                       | `open`, `paused`                                    | Marks the ticket as wanted. A device still has to claim it. Its assignee or a manager, since it uses the machine and the quota of whoever takes it. Below for a `paused` one                                                                                                                                                                                                                                                                                                                       |
| `hold`    |                                                       | `open`, `paused`                                    | Withdraws that request. Once cut, answered or sent back, the ticket no longer goes on by itself on its device                                                                                                                                                                                                                                                                                                                                                                                      |
| `claim`   | `session`, `watch`, `managed`, `manual`, `auto`, `on` | `open` → `working`                                  | `session` is a UUID in lower case. 409 while a dependency is not delivered, the project is full or launches are paused. `managed: true` says that this device resumes the ticket by itself after an answer. `manual: true` takes no place in the project. `auto: true`, for a start nobody watches, also gets 409 while the ticket has an `overlap`. `on` lists the tickets it starts from, the nearest first, four at most: each is left out of that comparison while it waits with `point.holds` |
| `stop`    | `text` (400)                                          | `working`, `review`, `landing` → `paused`           | The holding device or a manager                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `release` |                                                       | `paused`, `waiting`, `approval` → `open`            | The holding device or a manager. Drops the claim, the plan approval and the evidence. An `offered` ticket is for anyone again                                                                                                                                                                                                                                                                                                                                                                      |
| `retire`  | `text` (600)                                          | any inactive state → `retired`                      |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `reopen`  |                                                       | `retired` → `open`                                  |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `answer`  | `text` (12,000), `files`, `approve`, `resume`         | `waiting` → `paused`                                | See below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `approve` | `sha`                                                 | `approval` → `landing`, or `delivered` for a report | `sha` is the commit of the evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `correct` | `text` (12,000), `files`, `resume`                    | `approval` → `paused`                               | Sends the delivery back. Drops the evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `note`    | `text` (12,000), `files`                              | any state                                           | Adds a line to the history, on a delivered or retired ticket too. Raises `rev` and changes nothing else: a device that works on the ticket reads it again after the 409, then goes on                                                                                                                                                                                                                                                                                                              |
| `follow`  | `index`, `criteria`, `title`, `scope`, `proof`        | `delivered`                                         | Opens a ticket for finding number `index`. Only `index` and `criteria` are required                                                                                                                                                                                                                                                                                                                                                                                                                |
| `accept`  |                                                       | `open`                                              | A manager takes a request that came from another project                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `decline` |                                                       | `open` → `retired`                                  | A manager refuses it                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `attest`  | `sha`, `stage`, `reference` (100)                     | `delivered`                                         | A manager records `merged`, `published` or `deployed`. `reference` is a release tag, a job ID or a deployment ID                                                                                                                                                                                                                                                                                                                                                                                   |

A request that came from another project (`point.kind` is `request`) takes only `accept` and `decline` until a manager settles it. Any other action, `note` included, gets 403 or 409.

`launch` on a `paused` ticket asks the device that holds it to go on: `resumeRequested` is then `true`. When there is a `point`, its `until` is set 24 hours ahead. Until that time the ticket is in no inbox and raises no alert. Then it waits for a person again. The author of an `offered` ticket may ask too. Done by hand (`claim.manual`), a ticket only takes it from its assignee. The device answers with `resume`. When it cannot go on, it sends a `note` with `stuck: true`, whose text becomes the one of `point`. A ticket without one gets a `point` of kind `machine`. `hold`, or an `edit` that changes the request, withdraws it.

`answer` settles a question or a plan. Who may answer follows `point.audience`: `manager` for a project manager, `holder` for the account holding the ticket, and for the author and the managers of an `offered` one, otherwise anyone with rights on the ticket. For a plan, `approve: true` accepts it and anything else drops it. `resume: true`, from the account holding the ticket or from the author or a manager of an `offered` one, asks its device to start again. The ticket then waits in `paused` for `resume`. `correct` takes it in the same way.

A project runs as many agents as `parallel` says. A ticket takes a place in `working`, `review` and `landing`, except when it is done by hand, when its review waits for a person, and when a claim made with `watch: true` has given no sign for ten minutes. Such a claim still holds, and goes on when its device comes back. An approval, and the delivery that follows, need no place.

**The device that holds the ticket only** (403 for any other):

| Action           | Body                                                                   | From state → to state                                      | Notes                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resume`         | `session`, `watch`, `managed`, `manual`, `review`, `landing`           | `paused` → `working`, `review` or `landing`                | 409 for the same reasons as `claim`. `watch`, `managed` and `manual` are read again. See below for `review` and `landing`                                                                                                                                                                                                                                             |
| `session`        | `session`                                                              | `working`                                                  | Records a new work session                                                                                                                                                                                                                                                                                                                                            |
| `plan`           | `text` (1,600), `high`                                                 | `working`, or → `waiting` when sensitive                   | A `high` risk plan waits for `answer` with `approve: true`                                                                                                                                                                                                                                                                                                            |
| `ask`            | `text` (4,000), `choices`, `recommendation` (600), `audience`, `media` | `working` → `waiting`                                      | See below                                                                                                                                                                                                                                                                                                                                                             |
| `submit`         | See below                                                              | `working` → `review`, `approval`, `landing` or `delivered` |                                                                                                                                                                                                                                                                                                                                                                       |
| `review`         | `sha`, `text` (1,600), `ok`                                            | `review` → `approval`, `landing` or `paused`               | `ok: true` records the review. Anything else pauses the ticket                                                                                                                                                                                                                                                                                                        |
| `pending-review` | `sha`, `text` (700)                                                    | `review`                                                   | Asks a person to review by hand                                                                                                                                                                                                                                                                                                                                       |
| `refresh`        | `sha`, `text` (1,600), `work`, `session`                               | `approval`, `review` → `paused`                            | The base moved. With `work: true`, also from `landing`, and the ticket goes straight to `working` with a new `session` and the same flags as `resume`: the device brings the commit up to date and submits it again. An approval already given does not cover the new commit                                                                                          |
| `incident`       | `text` (1,600), `reason`                                               | `working`, `review`, `landing` → `paused`                  | `reason: "return"` asks for a person                                                                                                                                                                                                                                                                                                                                  |
| `usage`          | `usage`, `role`, `partial`, `waits`                                    | any, while the claim lasts                                 | Adds measured usage. `role` is `patch`, `plan`, `worker` or `review`. `waits` says how many of its requests only kept the cache                                                                                                                                                                                                                                       |
| `published`      | `sha`, `link` (500), `auto`                                            | `landing` → `approval`                                     | `link` is the `https://` address of the request on the Git host. With `auto: true`, the device merges it itself                                                                                                                                                                                                                                                       |
| `revision`       | `sha`, `link`, `text` (1,400)                                          | `approval` → `paused`                                      | The Git host asks for a change                                                                                                                                                                                                                                                                                                                                        |
| `merged`         | `sha`, `link`, `delivery` (500), `stages`                              | `approval` → `delivered`                                   | The request was merged                                                                                                                                                                                                                                                                                                                                                |
| `rest`           | `sha`, `text` (1,600), `lasts`, `holds`, `with`                        | `landing`                                                  | The work has landed, and nothing is left but its deployment, for `lasts` seconds at most. The ticket stays in `landing` with a `point`: its place and its files go to the next ticket. With `holds: true`, the work has not landed: it waits for the next ticket, to land with it, and keeps its files. `with` is the ID of the ticket whose delivery brings it along |
| `land`           | `sha`, `delivery` (500), `stages`                                      | `landing` → `delivered`                                    | Delivered locally                                                                                                                                                                                                                                                                                                                                                     |

A ticket stopped during its review, by `stop` or `incident`, goes to `paused` with `point.step` set to `review`. The device that still holds the verified commit may then send `resume` with `review: true`: the ticket returns to `review` with its evidence, and only the review is left to do. A delivery stopped in `landing` is kept the same way, with `landing: true`. In any other case these fields have no effect and the ticket goes to `working`.

`published` with `auto: true` says that the device waits for the checks of the request and merges it. `point.until` is then set two hours and five minutes ahead. Until that time the ticket is in no inbox and raises no alert. When the merge fails, the device sends a `note` with `stuck: true`: its text becomes the one of `point`, and the ticket reaches a person at once. They may have been told of it before, so another text also puts in `point.news` the revision of that note, and alerts go by it. When a deployment follows the merge, it sends a `note` with `lasts`, a number of seconds up to 172,800: the text becomes the one of `point` too, and `point.until` moves that far ahead. After a push, `rest` does the same: until `point.until`, the ticket is in no inbox either.

`stages` records what followed the delivery, as `attest` does: up to three `{"stage":…,"reference":…}`. It takes a manager, or a project whose `approval` is `checks`.

`ask` takes 2 to 6 `choices` of 400 characters at most and a `recommendation`. `audience` is `manager` or `holder`. `media` lists the numbers of the [attachments](#post-apiticketsidmedia) to show. A project lets a ticket ask 2 questions, or the number set with `update-project`. One more does not reach anyone: the ticket goes to `paused` with `One question too many. Clarify the ticket.`, and `answer` then gets 409.

The history keeps each question whole. The `detail` of its `ask` event holds the text, the numbered options, the recommendation, the audience and the names of the attachments, one per line. The files themselves are deleted with the answer.

`answer`, `correct` and `note` take `files`, the numbers of the [files](#post-apiticketsidfiles) that go with the text.

`submit` hands in the result.

| Field         | Content                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `sha`, `base` | Full commit hashes of the result and of its base                                                                  |
| `files`       | Changed paths, up to 500                                                                                          |
| `gates`       | Checks that passed: `check`, `regression`                                                                         |
| `later`       | `true` when the full check is still to come, once for this ticket and those built on it                           |
| `on`          | The tickets not delivered yet whose work it holds, as in `claim`                                                  |
| `commands`    | The commands behind `gates`. Only well-known ones are kept, such as `npm test` or `cargo test`                    |
| `summary`     | 4,000 characters                                                                                                  |
| `complete`    | `true` when nothing is left to decide. Otherwise the ticket waits for approval                                    |
| `assumptions` | Up to 8 lines of 400 characters. Any assumption makes the ticket wait for approval                                |
| `red`         | Commit of the failing test, required with `proof: "tests"`                                                        |
| `known`       | Up to 20 lines of 300 characters: tests that fail and are not due to this change                                  |
| `plain`       | `true` for work done without a plan. `high` then says alone if it must be reviewed                                |
| `inline`      | `true` for an `express` change that the conversation wrote itself. Ignored once an agent has worked on the ticket |
| `peers`       | For the last ticket of a workspace plan: what each earlier one delivered, in order, as `{"project":…,"sha":…}`    |
| `findings`    | Up to 5 lines of 400 characters                                                                                   |
| `report`      | 12,000 characters. Required for a `report` ticket                                                                 |

A plan must exist first, except on the `express` route or with `plain: true`. A `report` ticket sends `sha` equal to `base`, no `files` and no `gates`, and waits for approval.

In a project whose `approval` is `checks`, no person is asked when nothing is left to judge: a result whose checks have passed goes to `landing`, a sensitive one once its review is favourable, a report goes to `delivered`, and a plan is accepted. `evidence.approval` then starts with `auto:`, and the event says which rule applied. An assumption, a `visual` proof and a question still wait for a person.

### `POST /api/tickets/ID/pulse`

`{"session":"…"}`, without `rev`. Tells the store that a watched claim is still alive. Only a device that claimed with `watch: true` needs it.

### `POST /api/tickets/ID/media`

Stores an image or a sound for the next question of a ticket. Only the device working on it (state `working`). Answers 201 with `{"n":…,"type":…,"name":…,"size":…}`.

| Field  | Content                                                      |
| ------ | ------------------------------------------------------------ |
| `n`    | Number from 1 to 7. Sending a number again replaces the file |
| `name` | File name of 120 characters, without folder                  |
| `data` | The file in base64, 1,048,576 bytes at most once decoded     |

The type is read from the file itself: PNG, JPEG, WebP or GIF image, MP3, OGG or WAV sound. A question shows at most six images and one sound. Then name the numbers in `ask`, for example `"media":[1,2]`. Files that the question does not name are deleted, and so are the files of a question once it is answered.

Attachments are kept in the store with the ticket. On a shared store they are sent to it, unlike your code.

### `GET /api/tickets/ID/media/N`

Answers the bytes of the file with its type, for anyone who sees the ticket. `?json=1` answers JSON with the file in base64 in `data`.

### `POST /api/tickets/ID/files`

Stores an image or a sound for your next `answer`, `correct` or `note`. Any member or manager of the project, from a device or the dashboard, in any state. Same `name`, `data` and types as [above](#post-apiticketsidmedia), and the store picks the number. Answers 201 with `{"n":…,"type":…,"name":…,"size":…}`.

Then name the numbers in the action, seven at most, for example `"files":[3]`. These files stay with the history of the ticket, and the agent gets them with your text. Sending a file deletes the ones sent to this ticket more than a day earlier that no action has named. A ticket holds 40 files. One more gets 409.

### `GET /api/tickets/ID/files/N`

Answers the file like `GET /api/tickets/ID/media/N`.

### `GET /api/live`

A WebSocket that tells you when to read again. Connect with the bearer token of a device. The address takes no parameter.

| You receive          | Meaning                                                          |
| -------------------- | ---------------------------------------------------------------- |
| `ready`              | Connected. Read what you need once, then wait                    |
| `change`             | Something changed in a project you see. The frame says no more   |
| `revoked`, then 4001 | The token expired or was revoked. Do not reconnect with it       |
| Close code 4011      | The store could not check your access. Reconnect, and read again |

Send nothing: a message closes the socket with 1008. A request without a WebSocket upgrade gets 426 from a shared store and 400 from the local one. 503 means that a shared store has no live updates for now. Without a WebSocket, poll `GET /api/attention?watch=1`.

### `GET /api/attention`

Answers what waits for this account: `{"cursor":…,"observedAt":…,"rows":[…],"more":false,"projects":[…]}`. Each row gives `id`, `project`, `rev`, `topic`, `title`, `kind` and `updated`. `next` is there when a ticket will wait for someone at that time without any change: ask again then, without the cursor. `questions=1` adds the pending question to each row. Send back the last `cursor` to get only `{"cursor":…}` while nothing changed. `project` and `space` limit the answer. `watch=1` always answers `{"cursor":…}` alone: it changes as soon as anything you see changes.

### `GET /api/usage`

Answers measured usage by project and route. `project`, `space` and `days` limit it.

### `POST /api/admin`

`{"action":"…",…}`. Device tokens only.

| Action           | Body                                                                                                                                                                      | Who                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `project`        | `project`, and any of the fields of `update-project`                                                                                                                      | Administrator                                                          |
| `update-project` | `project`, and any of `name` (100), `summary` (400), `spaces` (12 names of 60 characters), `parallel` (1 to 8), `questions` (1 to 100), `approval` (`person` or `checks`) | Administrator                                                          |
| `account`        | `account`                                                                                                                                                                 | Administrator                                                          |
| `accounts`       |                                                                                                                                                                           | Administrator                                                          |
| `invite`         | `account`                                                                                                                                                                 | Administrator, or the account itself for another device                |
| `web-code`       | `account`                                                                                                                                                                 | Administrator                                                          |
| `remove-account` | `account`, `apply`                                                                                                                                                        | Administrator                                                          |
| `grant`          | `account`, `project`, `role`                                                                                                                                              | Manager of the project                                                 |
| `revoke`         | `account`, `project`                                                                                                                                                      | Manager of the project                                                 |
| `members`        | `project`                                                                                                                                                                 | Manager of the project                                                 |
| `devices`        |                                                                                                                                                                           | Any account, for its own. An administrator gets those of every account |
| `revoke-device`  | `device`                                                                                                                                                                  | The account, or an administrator                                       |
| `log`            |                                                                                                                                                                           | Administrator                                                          |
| `pause`          | `on`                                                                                                                                                                      | Administrator                                                          |

`pause` with `on: true` holds every launch and resumption of the store, and `on: false` lifts it. Meanwhile `claim` and `resume` answer 409. Everything else still works: answers, notes and corrections are recorded, and the work they free starts when the pause ends. A session already running goes on to its end.

### `POST /api/admin/import`

Imports the history of tickets that ran elsewhere. The administrator only, from a device. The request takes 4,194,304 bytes.

`{"project":"…","records":[…]}` with 1 to 12 records: one ticket alone, or one whole bundle. Each record gives `id`, `rev`, `created`, `updated`, `data` (the fields of a ticket, with its `state` and a `usage` object, `{}` when nothing was measured) and `events` (one per revision, numbered from 1, with a `detail` of 12,000 characters at most, kept as written, spaces at both ends included). A record is `open`, `retired` or `delivered`, and holds no claim. A delivered one carries its `evidence` and `delivery`.

Answers `{"imported":n,"skipped":n,"updated":n}`. Sending the same records again changes nothing and answers `skipped`.

A ticket whose history grew is extended and counted in `updated`. Two conditions: the events the store knows are the beginning of the new ones, and the ticket has not changed in this store since its import. Send it alone: a bundle is not extended. Anything else on a known ID answers 409 and nothing is overwritten.

## Examples

Work a report ticket by hand, from creation to approval:

```sh
api() { curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$@"; }
URL=http://127.0.0.1:8788

ID=$(api -d '{"project":"shop","title":"Compare the two caches","criteria":"A page of findings","origin":"study-1","proof":"report"}' \
  $URL/api/tickets | jq -r .ticket.id)
api -d '{"rev":1,"session":"'$(uuidgen)'"}' $URL/api/tickets/$ID/claim
api -d '{"rev":2,"text":"Read both, measure, write the page"}' $URL/api/tickets/$ID/plan
SHA=$(git rev-parse HEAD)
api -d '{"rev":3,"sha":"'$SHA'","base":"'$SHA'","summary":"Cache B is faster","report":"…"}' $URL/api/tickets/$ID/submit
api -d '{"rev":4,"sha":"'$SHA'"}' $URL/api/tickets/$ID/approve
```

Ask a question with a screenshot, then answer it. The ticket is in `working` at revision 3, claimed and with its plan:

```sh
(printf '{"n":1,"name":"before.png","data":"'; base64 -w0 before.png; printf '"}') > body.json
api -d @body.json $URL/api/tickets/$ID/media
api -d '{"rev":3,"text":"Which layout?","choices":["Two columns","One column"],"recommendation":"Two columns","media":[1]}' \
  $URL/api/tickets/$ID/ask
api -d '{"rev":4,"text":"Two columns","resume":true}' $URL/api/tickets/$ID/answer
api -d '{"rev":5,"session":"'$(uuidgen)'"}' $URL/api/tickets/$ID/resume
```

## Not covered

These routes exist and may change without notice: `/api/auth/*` (linking a device, signing in a browser), `/api/bundles`, `/api/workspace-plans`, `/api/requests`, `/api/interfaces` and `/api/device-usage`. So do the `overview` and `live` parameters of `GET /api/me`, which serve the dashboard.
