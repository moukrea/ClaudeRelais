# Claude Relais · design decisions

[Français](proposal.fr.md) · [User guide](guide.md) · [Walkthroughs](https://moukrea.github.io/ClaudeRelais/en/#demo) · [Measurements](benchmarks/README.md) · [Team setup](cloudflare.md)

This page gives the reasons behind the way Relais works today. The [guide](guide.md) explains how to use it.

One idea runs through it all. **The conversation steers the work. A ticket carries it out at a low cost.** A question or a few edits to the same view gain from what the session already knows. A change you can name, test and deliver deserves a ticket, even when it takes one line.

## 1. One command in the right folder

`claude-relais` opens a conversation on the project of the current folder, or of a folder above it. At the root of a workspace, the conversation covers the projects linked on this device that your account can open.

**The program does the bookkeeping.** It records the ticket, claims it, prepares the worktree, runs the checks and delivers. None of these steps calls a model. A model is called only to decide, to write or to review.

One number follows the change from the request to the delivery, with its questions, checks and reviews.

| Situation                           | First choice                                             | Reason                                                            | When to change                                                   |
| ----------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| Question, incident, series of edits | The conversation, or `--direct` without the Relais tools | The context is already there                                      | Open a ticket once the expected result is clear                  |
| Changes you follow                  | One ticket per result, done in the conversation (`here`) | No new session reads the project again                            | Hand it to an agent to keep the conversation free                |
| Small independent fix               | An express ticket, in the conversation or with `quick`   | A single request, without tools                                   | Unknown scope, ambiguous replacement or failed check             |
| Larger change                       | A request in the conversation, or `ticket` then `go`     | The agent starts from the ticket, not from the whole conversation | A product choice is missing: the agent asks one precise question |
| Linked steps, one delivery          | `bundle`, in one repository                              | One approval for the whole                                        | A sensitive step keeps its own review                            |
| Several projects                    | Linked tickets, or a workspace plan                      | No agent has to coordinate the others all the time                | Add a joint test for a shared result                             |
| Tracking and sorting                | `status`, `inbox`, `triage`, `stats` and the dashboard   | Reading a state calls no model                                    | Open a conversation when it takes reasoning                      |

**A small fix must stay small.** When the conversation already has the whole replacement for one file, it sends it with the ticket. Relais checks the original content, the exact excerpt and the worktree, then runs the usual checks. No other session starts.

Otherwise, an express ticket asks for the fix in a single request. It accepts one to five files tracked by Git, with at most 7,200 characters including the rules that apply to them. It leaves out dependencies, resumed work, sensitive paths, high risk, visual results and tests that must first fail. When one request is not enough, an ordinary agent goes on with the same ticket, in the same worktree.

## 2. Split by deliverable

A new session has a fixed cost: it reads the project, the ticket and the description of its tools. In a long session, every request reads the context again, and that context grows. Splitting the work reduces the second cost and pays the first one again. The balance depends on the project, so Relais sets no number of requests per ticket.

**Split off a part when it has its own result, its own evidence, its own delivery and a stable interface with the rest.** In the other cases:

- Put in one ticket the changes that touch the same files or follow one another.
- Use a bundle when several steps each have a check but ship together.
- Stay in the conversation for a series of edits.
- Ask for a read-only opinion only if the answer can change a decision.

The tool that creates tickets states this rule, because the conversation reads its description every time. A ticket holds up to 24,000 characters and 64 files. A long one does not have to be cut for lack of room.

## 3. Architecture and responsibilities

```text
You ── claude-relais ── conversation of the workspace or project
         │                         │ request
         │             Rust runner ├── worktree + checks
         │                         └── Claude Code in Jaunt or tmux
         │                                  │ question
         └── Questions window ── ticket ◀───┘
                  │                │
           authorised reply        ├── SQLite + local event
                  └─▶ resume       └── Worker + D1 + WebSocket
                                   │
                    Dashboard · reads and settles decisions
```

You can go on talking while an agent works on its ticket. Its Jaunt tab or tmux session shows the work, and you can type there. In standard mode, you accept or refuse tool permissions in that terminal. Dedicated mode skips them and needs explicit consent on the device. Relais checks the [budget](guide.md#what-the-budget-controls) on reported usage, so a request in flight can exceed it.

- **Device.** Model settings, recipes, commands, worktrees, logs and topic notes stay on it. No model watches the time. A background job can go on after the terminal closes.
- **Conversation.** It sees only the projects linked on this device. A named topic keeps a short note and the IDs of its sessions. `topics` shows them without a model. The journal keeps a hash of each message. With `--journal`, it also keeps the text, on this device only.
- **Store.** The local SQLite service and the Cloudflare Worker follow the same contract and pass the same tests. Each revision of a ticket has an event. A claim belongs to an account and a device. Each change names the revision it starts from, so two devices cannot take the same ticket. A device that goes silent frees its place and keeps its ticket.
- **Agent.** By default, it is an ordinary Claude Code session in the worktree of the ticket. It receives the ticket as it was typed, the way to ask a question and the way to close. It makes its own plan. The guided path (`--flow guided`) adds a plan to approve and quoted files.
- **Checks.** Relais commits the work and runs the commands of the recipe. A test that already failed on the base is noted and stops nothing. Only a new failure goes back to the agent.
- **Reviewer.** A second agent reads the riskiest changes: a sensitive path, a high risk, or more than 400 lines of code changed by an agent. After two refusals, a person decides.
- **Browser.** The dashboard shows the projects that the account can read. There a person can answer a question, approve a plan or a delivery, or send it back. Starting work and administration stay on a device. A link to a ticket gives no right.

### Who is told when an agent stops?

The agent saves its work, records a question and exits. Its place in the project becomes free for another ticket. The ticket itself stays on its device. A question has two to six options and a recommendation. A ticket can ask two questions, or the number set for the project. One more sends it back to be rewritten, because the request was not clear enough. With five decisions waiting for the same account, no other agent starts.

A local process opens **Questions** on the desktop and sends one alert for each event. It waits for a change in the local store or a signal from the shared one, and never calls a model. An open conversation can present the decision by itself. That turn uses quota.

The same account can answer from another device. A manager can settle a product choice. Only the device that holds the ticket resumes the work, after checking the rights, the revision, the recipe, the budget and the free places. When another account answers, the holder decides when to go on, unless the ticket was offered to everyone. An answer never approves a delivery.

If the device was off, open `claude-relais` there to find the answers that came in.

[See where a question reaches you](https://moukrea.github.io/ClaudeRelais/en/#questions) · [Follow a change across two projects](https://moukrea.github.io/ClaudeRelais/en/#cross-project)

### Coordinate through the store

Agents do not talk to one another. In a running exchange, each of them would read messages that do not concern its work. Tickets carry what the others need.

| Link           | What crosses                                                                  | What can start                                                                                                                       |
| -------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Dependency     | The expected ticket and, if needed, a condition: merge, release or deployment | The dependent ticket, once the condition is met. Relais can verify a merge. A manager attests the other stages, for the exact commit |
| Request        | A confirmed brief, with its author and source project                         | A draft, once a manager of the receiving project accepts it. A refusal blocks the ticket that asked                                  |
| Interface      | A contract of 1,200 characters at most, published for one project             | Only the tickets that ask for it receive it. Once it is withdrawn, no new run starts with it                                         |
| Workspace plan | A topic, a short note and one ticket per project, each with its own delivery  | One confirmed sequence, with a cap for each ticket. The last test can read what the earlier projects delivered                       |

Each agent works in its own repository. The store keeps no copy of it. If an old decision is missing, ask the ticket that holds it with `consult`. When a joint test fails, the last delivery stops and the earlier ones stay.

No recurring call keeps a cache warm between tickets. While a job runs, the conversation can send a few one-word turns to keep its own. A local script [counts what messages between sessions use](development.md#local-coordination-accounting).

## 4. Evidence and trust

1. **A ticket says what will prove it.** It records the project, the author, the criteria and the kind of evidence. A risk found during the work calls for a review.
2. **The draft in the checkout stays in place.** Each ticket has its own branch and its own worktree. The checks run on the exact commit, and Relais makes sure that they leave the tree clean. A test that must first fail is frozen at its commit. A test that already passes does not reproduce the bug.
3. **A person approves each delivery by default.** Two settings change that. `--auto-land` integrates low-risk changes, and only with a regression command and a list of sensitive paths. `--approval checks` lets the checks of a project approve, along with the review of a sensitive change. A question, an assumption and a visual result always wait for a person.
4. **An approval covers one commit.** It targets the full hash. Before delivering, Relais checks the commit, the recipe, the destination and the base again. For a local delivery, if the base has moved, the checks run on a new commit, which needs its own approval. The integration branch moves only if nothing else has moved it. A pull or merge request keeps its commit, and its host says whether it still merges.
5. **Tests prove only what they cover.** A check can also fail for an unrelated reason. Read the diff and the logs of a sensitive change. A shared store keeps the evidence that a device declares. If some devices cannot be trusted, require a protected CI and an outside review before the merge.
6. **Dedicated mode is powerful.** The consent covers every Relais session on the device. An open agent has a shell: the hooks remind it of the contract and are not a sandbox. A sealed agent can only read and edit files. Bubblewrap isolates the check commands and cuts their network. It does not isolate the conversation. Keep standard permissions on any other device. Never give an unknown repository or production access to a session without permission prompts.

## 5. Defaults and when to change them

| Choice       | Default                                                                                                                                                           | Reason                                                                          | When to change it                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Session size | Summary at 300,000 tokens for a conversation, 250,000 for an agent, 130,000 for both with Haiku 5.5. Bash output cut at 30,000 characters                         | Every request reads the whole context. Haiku 5.5 costs more past 100,000 tokens | A summary loses what the work needs                                                                          |
| Cache        | One hour for a conversation, five minutes for an agent. For subagents, one hour if the last ones of the folder waited often enough                                | A conversation waits for a person. An agent rarely waits                        | `usage` suggests another duration                                                                            |
| Launch       | A message starts one job or confirms one group                                                                                                                    | An unclear sentence cannot start a series of sessions                           | `--no-delegate` to launch nothing from the conversation, `--auto-start` for tickets that start by themselves |
| Waiting      | The agent exits and a local process listens                                                                                                                       | A session that waits would hold a place                                         | `RELAIS_QUESTIONS` and `RELAIS_NOTIFY` if alerts come in the wrong place                                     |
| Resume       | A session goes on if its cache is probably warm or its context small. Otherwise an agent starts again from the ticket and its worktree, and the conversation asks | Writing a large context again can cost more than starting from a note           | Lost context harms the result                                                                                |
| Review       | High risk, sensitive paths and more than 400 lines changed by an agent. Where checks approve alone, this limit covers every change                                | A review is a whole session of its own                                          | A sample of small deliveries shows faults: lower `--review-lines`                                            |
| Delivery     | A local integration branch, after approval                                                                                                                        | The base branch and the checkout do not move                                    | Pull or merge request with CI for a shared repository                                                        |
| Isolation    | Bubblewrap for the check commands                                                                                                                                 | They run code that a model has just written                                     | Strengthen it before giving an agent production access                                                       |
| Sharing      | Tickets stay on the device                                                                                                                                        | One person needs no server                                                      | Before sharing, choose the Cloudflare account, the location of the data, the owners and the retention        |
| Code Mode    | Off                                                                                                                                                               | It is an experiment of Claude Code                                              | A comparison of the same work with and without it                                                            |

### What stays out

- **Recipes.** The store never carries them, so a remote project cannot send a command to a device. Link each clone and install its dependencies there.
- **Branches.** The store does not copy them. Use a Git host when two devices work on changes that depend on each other.
- **One delivery for several repositories.** A workspace plan delivers each project separately.
- **Stacked requests.** An open request does not satisfy a dependency. The next ticket waits for the merge.
- **Two-way sync with a tracker.** A ticket has a field for an outside reference and a history of events. Jira or Linear would need stable IDs, a rule for conflicts and a sync that can run twice without harm.
