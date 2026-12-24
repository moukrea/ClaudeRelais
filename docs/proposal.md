# Claude Relais · design decisions

[Français](proposal.fr.md) · [Interactive proposal](https://moukrea.github.io/ClaudeRelais/proposal.html) · [Walkthrough](https://moukrea.github.io/ClaudeRelais/en/#demo) · [Benchmarks](benchmarks/README.md) · [User guide](guide.md) · [Team setup](cloudflare.md)

Use conversation to steer the work. Make tickets inexpensive to execute. A question or several refinements to the same view benefit from the context already in the session. A change with a clear outcome, check and delivery deserves a ticket even if the implementation takes one line.

## 1. One command in the right folder

`claude-relais` opens the project orchestrator from the project or any subdirectory. At a workspace root it covers accessible projects linked here. A work request can create and start a ticket. `--no-delegate` disables that launch. Questions open in a dedicated window. Chat also supports answers and delivery approval. Delivery approval is tied to the verified commit. Publishing requires an explicit instruction.

Earlier designs already separated guided and delegated work. The gap was **small changes that still need a real ticket**. Starting a scoping model, a scout and an implementer for every edit adds context, instructions and rereads.

The CLI validates the request, records the ticket, claims it and sets up the worktree without a coordination call. One number follows the patch, any fallback to tools, checks, questions, review and delivery.

| Situation                                | First choice                                        | Cost avoided                                               | When to expand                                           |
| ---------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------- |
| Question, incident, iterative edits      | Conversation, or `--direct` without ticket tools    | Repeated launches and context                              | Separate a task once its contract is clear               |
| Related changes you follow               | One ticket per outcome in the conversation (`here`) | Repeated project reads in fresh sessions                   | Delegate when you need the conversation for other work   |
| Independent testable fix                 | Express ticket in chat or `quick`                   | Another scoping model, tool definitions and repeated reads | Missing scope, ambiguous replacement or failed evidence  |
| Larger autonomous change                 | Work request or `ticket` then `go`                  | Reading the entire conversation again                      | Ask one specific question if a product choice is missing |
| Interdependent changes with one delivery | `bundle` in one repository                          | Repeated framing and delivery approvals                    | Review sensitive steps and prove the combined result     |
| Separate projects                        | Link tickets in chat or agree on a workspace plan   | Continuous coordination across agents                      | Use a joint regression for a shared outcome              |
| Tracking or sorting                      | `status`, `inbox`, `triage`, `stats` and dashboard  | Starting a model just to read state                        | Open a conversation when reasoning is needed             |

When the orchestrator already has the complete solution to a one-file fix, let it pass the replacement with the draft. The launcher checks the original Git blob, exact excerpt and worktree before running normal checks. A small local approval form can return the decision without another chat turn. The ticket, claim and evidence still exist.

The one-request path accepts one to five explicitly selected tracked files, at most 7,200 characters including applicable conventions. It excludes dependencies, resumes, outstanding decisions, high risk, visual checks and a new failing test. It checks unique non-overlapping replacements, original content and commit before writing. The tool-based implementer can continue the same ticket in the same worktree. A passing result still follows the project's delivery policy.

## 2. Split by deliverable

The earlier estimate put the optimum near 40 requests, or 50 to 70 after handoff costs. For `N` requests split into lots of size `n` with fixed cost `F` per lot and marginal context growth `g`, one approximate cost is `N × (F / n + g × (n − 1) / 2)`. Its minimum is near `√(2F / g)`. A cold resume, review or failed check changes those constants.

This model compares ways to divide work that can already be separated. A one-request fix is reasonable when the launcher absorbs the fixed cost. A 150-request feature can stay together if its pieces cannot be verified independently.

**Split when the part has its own outcome, evidence, delivery point and stable interface.** Use a bundle when separate checks contribute to one delivery. Keep context for iterative edits. Request a read-only consultation only when the answer will affect a decision.

## 3. What the trials show

**Eight related tickets.** The [pairs of trials](benchmarks/README.md) start with the same tool library. Every run passed the eight steps. With Opus 5.6, the eight tickets cost **$4.50 on average with Claude Code alone and $3.76 with Relais 0.22.7**. With Opus 5.5, Relais 0.22.4 did them for $5.95 instead of $9.04. Across the last eight pairs with that model the saving is 21.7%, from 2.3% to 37.1%. One project cannot establish a general saving.

**Local approval.** Since 0.18.1, an approval in chat takes a single request. Since 0.19.0, “I reviewed and approve” takes none: the eight approvals of the latest run cost nothing. From 0.15.0 a form can collect explicit approval for a low-risk local commit. For a multi-line edit made here, the full review opens in a local browser. Without a browser or a compatible form, review continues in chat. The cost effect remains unmeasured.

**Archived 0.1 measurements.** These predate interactive sessions in the Rust release. Repeat them to estimate savings today.

**Including the conversation.** Three paired trials of one synthetic price fix saved 35.50% in tokens and 15.14% in API equivalents versus Claude Code alone, with warm caches and a compact confirmation. The edits were identical. A separate trial with approval in chat used more tokens than Claude Code alone. Count the whole workflow before adopting it.

**Execution only.** Each route passed nine runs across three synthetic tasks. Compared with R, X reduced tokens by 84.76% and cost by 64.07% in paired medians. Forced scoping V increased cost by 77.63%. The first X with tools reduced cost by 21.55% while increasing volume by 4.59%. [Results and limitations](benchmarks/README.md).

For a rough daily estimate, take the **share of spend** eligible for express changes before optimization. Assume each fallback adds the cost of a full implementation. The simulated daily saving is `eligible share × (59.86% − fallback rate)`. With 20% eligible spend and 10% fallback, this is about 10% overall. Other work is assumed unchanged. The estimate can be negative. A full retry can cost more than the original.

Replace this assumption with local measurements. Count the conversation, failed attempts, context length, resumes, blind quality checks and human review time. The dashboard adds observed usage, without crediting hypothetical savings. API equivalents do not measure changes in subscription allowance directly.

## 4. Architecture and responsibilities

```text
You ── claude-relais ── workspace or project chat
         │                         │ short request
         │             Rust runner ├── worktree + checks
         │                         └── Claude Code in Jaunt or tmux
         │                                  │ question
         └── Questions window ── ticket ◀───┘
                  │                │
           authorized reply       ├── SQLite + local event
                  └─▶ resume      └── Worker + D1 + WebSocket
                                   │
                    Dashboard · reads and settles decisions
```

An independent session can work on a focused ticket while you continue talking to the orchestrator. Follow the agent in its Jaunt tab or tmux session and type there if needed. In standard mode, approve or refuse tool permissions in that terminal. Dedicated mode requires explicit consent on that device. The [interactive budget](guide.md#what-the-budget-controls) is checked after reported usage and can overshoot by work in flight.

- **Device.** Model configuration, recipes, commands, context, logs, worktrees and topic notes stay local. A process handles the requested run. No model watches a clock. A background job can continue after the terminal closes.
- **Conversation.** Named topics retain a short note and session IDs. `topics` handles inspection and resume preparation without inference. The journal stores hashes by default. `--journal` adds prompt text locally. MCP tools restrict the project list to linked projects. Ask for a second opinion to open a read-only consultant session on the same ticket. Relais shows its cost limit before launch.
- **Store.** The Rust SQLite service and the D1 Worker implement the same ticket contract. Each revision has an event. A claim belongs to an account and device. Revision checks, dependencies and a unique index prevent duplicate work. Waiting frees execution capacity while retaining the claim. A lost heartbeat never transfers ownership.
- **Implementer.** It receives criteria, selected excerpts, decisions and available evidence. It can ask for clarification. File tools work in the worktree. The local recipe supplies test commands. The runner controls publication.
- **Reviewer.** At high risk a separate session reviews the diff against the criteria. A first rejection allows a correction. The next asks for human help. The launcher checks actual changes for risk. On the guided path (`--flow guided`), this includes deleted test lines and files outside the scope, and incomplete diff transport or binary changes require human review pinned to the hash.
- **Browser.** Workspaces group projects. Project roles control visibility. A browser session reads, and settles a pending question, plan or delivery with the rights of its account. Work, delivery and administration remain on a device. Sharing a ticket URL confers no permissions.

### Who wakes up when a worker stops?

The worker saves its progress and releases the project slot. The claim stays on its device. Relais records one question, two to four options and a recommendation. Two questions are allowed. A third sends the ticket back for clarification. Five outstanding decisions pause new starts.

The local helper opens **Questions** on the desktop and sends one alert for that event. In a terminal it can show the full question and numbered choices. It listens for committed changes through a file event or an authenticated WebSocket. The helper makes no model calls. An open chat can spend quota to present a decision and refresh its cache. The dashboard has its own subscription.

A topic can span projects. The inbox follows access rights. Each relevant chat prompt can receive up to ten short updates. The holder answers technical questions. A manager can settle a product choice. The same account can answer on another device. Only the original job may resume automatically, on its own device after rechecking permissions, scope, revision, budget and available slots. Another account’s decision stays on the ticket until the holder resumes, unless the ticket was offered to everyone.

A managed wait can survive closing the chat. If you shut down the device, open `claude-relais` there to recover pending replies. A decision never approves delivery.

[See all five channels](https://moukrea.github.io/ClaudeRelais/en/#questions) · [Test an answer across two projects](https://moukrea.github.io/ClaudeRelais/en/#cross-project)

### Coordinate through the store

| Link           | What crosses the boundary                                                   | What can start                                                                                                                                               |
| -------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dependency     | A required ticket and, optionally, a merge, release or deployment condition | The dependent ticket becomes eligible when that condition is met. Sync can verify a merge. External milestones require a manager’s commit-bound attestation. |
| Request        | A confirmed brief with requester and source project                         | A receiving manager triages a new draft. A decline blocks the source.                                                                                        |
| Interface      | A provider-managed contract for one consumer, up to 1,200 characters        | Only tickets declaring a use load it. Revocation prevents new runs with that interface.                                                                      |
| Workspace plan | A topic, short design and one independently delivered ticket per project    | One confirmed sequence with a separate cap per ticket. The final regression can read pinned snapshots of all earlier deliveries.                             |

A shared store carries no repository contents. An agent never needs an unbounded stream of messages from a sibling session. If a historical decision is missing, consult one relevant ticket on demand. Between tickets, no recurring model call keeps a cache warm. While a job runs, a few one-word turns can refresh it. A failed joint test can stop the final delivery but cannot roll back already delivered projects.

Count sends and the first requests following incoming messages separately from whole-session usage. Deduplicate their union by request and keep cache reads visible. This is activity associated with communication. Estimating savings requires a matched comparison with the same acceptance tests. [Reproduce the accounting](development.md#local-coordination-accounting).

## 5. Evidence and trust

1. A ticket records project, origin, observable outcome and evidence type. On the guided path, missing scope implies high risk and a sensitive plan needs approval before implementation. Risk discovered later requires review and delivery approval.
2. Each ticket has a branch. Uncommitted changes in the main checkout stay in place. The runner checks the candidate commit before commands and verifies that the tree stays clean. A red test is frozen at its commit. A test that already passes cannot reproduce the bug.
3. Low-risk automatic integration requires a regression command, sensitive paths and explicit opt-in. Visual work and assumptions require approval. So do high risk, incomplete checks and forge publication, unless the project lets its checks approve (`--approval checks`). Intermediate bundle steps stay on their private branch. Final approval covers the combined assumptions.
4. Approval targets a full SHA. Before delivery the runner checks the commit, recipe, destination and base. Local integration uses an atomic comparison against the previous branch value. A moved base requires fresh evidence. Forge checks match the request, base and commit.
5. Tests only establish what they cover. A red check can fail for unrelated reasons. Read the diff and logs for sensitive changes. Remote evidence is reported by the device. Require protected CI and external review if devices cannot be trusted.
6. Dedicated-device consent applies to every Relais session. Permission bypass is powerful. Open agents are ordinary Claude Code sessions: hooks only hold the ticket contract. Sealed agents add a tool list. Bubblewrap isolates check commands only. Keep standard permissions elsewhere. Avoid unknown repositories and production access on unrestricted sessions.

## 6. Defaults and decisions to revisit

| Choice         | Default or recommendation                                                                                                                   | When to reconsider                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Session limits | Model and effort from Claude Code, 300k chat window, 250k implementer window, Bash output limit of 30k characters                           | When compaction costs more than avoided rereads                                               |
| Cache          | One hour for chat, five minutes for short work and subagents, one hour for those that often wait, configurable per profile                  | Read the duration `usage` suggests over 30 days                                               |
| Evaluation     | Synthetic controls, then an opt-in real project                                                                                             | Agree budget and privacy first                                                                |
| Dispatch       | Available from chat, one start or one confirmed group per work message                                                                      | Track unwanted starts, interruptions and total cost including chat                            |
| Adoption       | Save at least 15%, twice estimated noise, lower token volume and keep all evidence passing                                                  | At 5–15%, weigh human time saved. Reject over 5% direct-work degradation or over 25% slowdown |
| Waiting        | A local process listens for events. The agent stops. An open chat can take automatic turns that use quota                                   | Check reconnection, missed alerts and duplicate resumes                                       |
| Resume         | No routine compaction. Resume while warm or below 100k tokens. Otherwise use a note and fresh context for workers, explicit choice for chat | When lost context harms results                                                               |
| Review         | High-risk tickets, sensitive paths, and more than 400 changed lines of code by an agent or where checks approve alone                       | Manually sample low-risk changes                                                              |
| Delivery       | Local integration by default. Explicit PR or MR with CI for shared repositories. Human merge                                                | Consider automation only under repository-specific permissions, tests and deployment policy   |
| Isolation      | Bubblewrap for recipes. Supervise sensitive operations                                                                                      | Strengthen isolation before delegating production access                                      |
| Distribution   | Public MIT code. Local tickets by default                                                                                                   | Choose Cloudflare account, data location, owners and retention before sharing                 |
| Code Mode      | Off, isolated experiments only                                                                                                              | Compare the same fixtures with and without it                                                 |
| Integrations   | External reference field and event history                                                                                                  | Jira and Linear need stable IDs, conflict handling and idempotent sync                        |

## 7. Pilot scope

The pilot includes shared tracking, local migration, a dashboard, roles and alerts. A single-repository bundle ships in one delivery. A workspace plan delivers each project separately. A failed joint check blocks the last delivery and leaves the earlier ones in place. Recipes stay local so a remote project cannot distribute shell commands. Link each clone and install its dependencies. Use a forge for dependent work across devices because the store never replicates branches.

Stacked requests, continuous pipeline polling, atomic cross-repository bundles and bidirectional sync remain outside this release. Automatic merging and restarts after a quota reset exist, off by default (`init --merge`, `init --auto-start` with the service). Each dependency waits for the selected milestone, from local delivery to an attested deployment. `sync` and `queue` are explicit. Launch limits can still overshoot on the final response.

For a voluntary one-week evaluation, record the scope and evidence before work. Compare edits, autonomous jobs and resumes against separate baselines. Require zero lost work, equal or better quality and a manageable inbox. Stop the affected route after a hidden-test regression or costly context loss.
