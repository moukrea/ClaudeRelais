# The benchmark protocol

Does Claude Relais cost less than Claude Code alone for work of the same quality? The runner gives each side the same initial files, requests and corrections. The judge checks the result after each step. The report counts every participating role and flags comparisons that need more evidence.

[Published runs and limitations](../docs/benchmarks/README.md) · [Synthetic projects and criteria](subject/README.md)

## Preview a case for free

Run these commands from the repository root with Node 22 or later. A preview prints the steps, the target repository and the number of words. It creates no files and starts no session.

```sh
node bench/run.mjs --side plain  --case project --out passes/project-c1
node bench/run.mjs --side relais --case multi   --out passes/multi-r1
```

| Case            | Work in each pass                                       | Conversations | Repositories                  |
| --------------- | ------------------------------------------------------- | ------------: | ----------------------------- |
| `scoped`        | Six independent fixes in the loan service               |             6 | A fresh Toolshed for each fix |
| `chain`         | Eight cumulative requests for the loan service          |             1 | Toolshed                      |
| `project`       | All eight loan requests, then three stock requests      |             1 | Toolshed with both commands   |
| `multi`         | The same eleven requests, switching projects            |             1 | Toolshed and Depot            |
| `everyday`      | Twelve short messages, questions and changes of mind    |             1 | Toolshed with a remote        |
| `long`          | The six fixes, the eight loan and the three stock steps |             1 | Toolshed with both commands   |
| `orchestration` | Four pieces of work asked for at once, then a follow-up |             1 | Toolshed with both commands   |
| `backlog`       | Thirteen pieces of work in one message, then one more   |             1 | Toolshed with both commands   |
| `heavy`         | A year of notes to read, then twice four features       |             1 | Toolshed with a desk log      |

The first four are the published ones: precise requests of 40 to 340 words. The other five follow how the tool is really used. `everyday` is typed the way people type, with a vague bug report, a "yes, go ahead", three unrelated changes in one message, one message in French, and questions that must change nothing. `long` compacts several times. `orchestration` asks for work done in parallel in the background, and leaves each side free to use its own agents. `backlog` hands over a whole release and goes away: which pieces wait for another one, how many agents run and when to stop are for the session to settle. `heavy` first has the session read about 200,000 tokens of notes, as a conversation that has lasted for days would hold, then asks for two large changes in it.

In `multi`, the stock requests follow loan requests 2, 4 and 6. Both sides work from the parent directory and receive the same short instruction naming the repository. The judge gets only that repository. Changes to the other checkout or its branches stop the pass. In `project`, the stock requests must also keep all eight loan requests working.

Use `--only scoped/01-overdue-boundary` to select one fix. Repeat `--only` for several. A cumulative case can resume from a saved prefix. It refuses to skip a prerequisite. To reproduce the higher-effort variant of the chain, add `--effort xhigh` on both sides. Keep it in separate folders.

## Settings

Both sides get the same options, recorded in `setup` in each `pass.json`. A pass can only resume with the settings it started with. What Relais sets by itself for its conversation is part of what is measured.

| Option                | Values                                                            | Default for the published cases | Default for the others     |
| --------------------- | ----------------------------------------------------------------- | ------------------------------- | -------------------------- |
| `--model`, `--effort` | An identifier or a level, or `native`                             | `claude-opus-5-5`, `high`       | `native`                   |
| `--extensions`        | `own` leaves Claude Code alone its plugins, `none` takes them off | `own`                           | `none`                     |
| `--window <tokens>`   | From 100000 to 1000000                                            | Left to each side               | 160000 in `long`           |
| `--approval`          | `reviewed`, or `screen` to type what the delivery asks for        | `reviewed`                      | `reviewed`                 |
| `--config <folder>`   | A private Claude Code configuration, signed in beforehand         | The account's own               | The account's own          |
| `--pause <minutes>`   | Really waits before the steps named by `--pause-at`               | None                            | None, two places in `long` |

- **Model and effort.** A given choice is typed on the launch command of both sides, as a person would, and also written in the Relais recipe. Any mismatch is allowed: `--case chain --model claude-haiku-5-5 --effort low` for hard work, `--case everyday --model claude-opus-5-6 --effort xhigh` for small work. With `native`, neither side gets a flag. Claude Code then reads its own settings, whose model and effort are copied in `setup`. Relais 0.18 and older still pass the model and effort of their recipe to the conversation. The report lists the models and efforts that really answered, by role, so this difference shows.
- **Extensions.** Relais starts its conversation without the person's plugins and MCP servers. `none` starts Claude Code alone the same way. Their instructions otherwise weigh on one side only. It also turns off the memory of Claude Code on both sides. A folder can have that memory online, which adds about 13,000 tokens to every request, or in files, which adds about 1,000: the comparison would then depend on the folder.
- **Suggested replies.** From the second reply on, Claude Code can read the whole conversation again to suggest the next message in grey. Relais turns this off since 0.18.2. The runner leaves it on for Claude Code alone, as people get it. `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false` saves the same amount without Relais.
- **Window.** The same size applies to the conversation on both sides, and to the agents of Relais. Relais accepts no less than 100000 tokens, and Claude Code alone does not finish `long` with so few.
- **Pauses.** `--pause 65` lets the one-hour cache expire for real. The wait and what the sessions do meanwhile count in the step that follows. With `--pause-pending`, the person leaves before approving the previous delivery. Relais then sends requests of its own to keep the cache alive.

## Running a billed pass

Real sessions require Claude Code, Git, tmux and a machine reserved for these throwaway projects. The Relais side also needs `claude-relais` on the path or an explicit `--bin`. Sessions run with permission checks skipped and project commands run with the account's own access. Keep the output folders private and separate from any production checkout.

**Each of the next two commands spends quota.** Each command has its own budget. Two thresholds of $30 allow $60 in total before any overshoot. For a shared budget, subtract the first pass's spending before starting the second side. The runner checks the threshold in API-equivalent USD between steps. The current step can exceed it. The threshold covers completed work, interrupted attempts, the independent reader and closing costs as they become available. Suggested replies and compactions may only appear when the session closes.

```sh
node bench/run.mjs --side plain  --case chain --out passes/c1 --budget 30 --real
node bench/run.mjs --side relais --case chain --out passes/r1 --budget 30 --real
```

- **Preparation.** Use a new folder for each pass. The runner creates the Git repositories, a private tmux server and an isolated store for Relais. It records the client version, model, effort, and the version and digest of the Relais binary. A build from source always gives the same version, so compare the digests. Keep the same account and setup throughout.
- **Messages.** Each side gets the exact text of every request. The runner verifies the recorded text after submitting it once. The messages of a step in `everyday` are typed one after the other. Each says what it expects: an answer, a change or either.
- **Replies.** The same rule reads both sides. When a change was asked for and none was made, a reply that ends on a question receives one fixed answer. A reply that asks nothing receives `Do it.`, once: this is what happens when Relais does not take a message for a request. What waits for an approval is approved first. An earlier step can already have made the change: before typing either sentence after the last message of a step, the runner runs the tests of that step on the project. If they pass, it types nothing and the reply ends the turn. When an answer was expected, the reply ends the turn whatever it offers. A project changed by a question fails the step, without a correction. All of these messages count. The sentences are defined in [pass.mjs](lib/pass.mjs) and [cases.mjs](lib/cases.mjs).
- **End of a turn.** The transcript must be quiet for 25 seconds. Claude Code must finish its background commands. In Relais, the conversation must also be free, with nothing left in the background, and the tickets out of their working states. A ticket left in the hands of a conversation that has stopped is given three minutes. In Relais, a question in the last paragraph of a reply holds the checks of the ticket under way, so the runner sends the fixed answer. Plain counts the same reply as finished once the project has changed. That extra message is a real cost of Relais and stays in its total.
- **Approval.** The runner uses `RELAIS_REVIEW=chat`. It can approve a matching local proposal by message, asking to see it again if needed. It checks the project, ticket revision, commit and integration branch. It leaves one minute of margin within the one-hour local window or the older 15-minute window. When a request is split into dependent tickets, intermediate approvals can be needed to reach the final result. A delivery that another one has overtaken is refreshed and checked again with the person's agreement, then approved. All approval messages count. By default the approval uses the words of a full review, so Relais integrates the local commit as the message arrives. When nothing else is left to do or to say, that approval sends no request at all. This protocol measures these chat approvals only. It cannot establish the savings of the interactive form. With `--approval screen` the runner types the words that the delivery asks for, `yes` most of the time.
- **Edits outside a ticket.** Work that a Relais conversation does in the project itself, without a ticket, is judged together with what it delivered, then committed as on the other side.
- **Pushes.** `everyday` has a local remote. A push is recorded with the branches that moved and whether one of them holds the whole delivery. A step that asked for one and did not get it is marked `NOT PUSHED`, without a correction. With Relais the branch to look for is its integration branch, pushed once the delivery is approved.
- **Interruptions.** The runner leaves trust, sign-in, permission and review dialogs to a person. Claude Code can ask about the project, the separate worktree folder supplied with `--add-dir` or the reader's folder. The runner stops on a paused ticket or a dialog and prints how to attach. After resolving the issue, repeat the same command. Completed steps stay in `pass.json`. An interrupted step receives its request again. Its comparison cost covers only the completed attempt. Inspect the incident and repeat the pass if it affected the result.
- **Spending.** The runner updates `spentUsd` in each conversation's `pass.json` after every step, on an interruption and at closing. Sum these amounts for all six conversations in a full `scoped` pass. A missing request count stops the run before the next step. Inspect the transcript and its accounting before resuming.

## Quality

Each [request](subject/) has hidden tests grouped into criteria and correction sentences written in advance. The judge runs in a temporary copy. It checks all applicable criteria, the project's own tests and the byte-for-byte match between committed artifacts and a fresh build. Each failed round gets one message containing the corresponding sentences. After two rounds of corrections, further failures stay in the report.

In `everyday`, `orchestration`, `backlog` and `heavy` every earlier request must still hold. In `long`, three of the six small fixes stop being checked once the loan rules replace the 14 days they rely on. The reply to a question is checked by a rule written in advance, which accepts any wording that names the right fact.

An independent reader checks the rules document at loan step 6. It always runs Opus 5.5 at high effort, whatever the pass compares. A fresh session receives the anonymous project, the question and the rule for answering yes. The correction stays with the judge. The reader cites files and lines. Its cost counts towards the run budget and is excluded from the comparison.

To judge a copy without calling a model, use one of these commands. The exit code is 0 for a pass, 1 for a failure or 3 for a missing reader verdict. Supply that verdict with `--reader yes` or `--reader no`.

```sh
node bench/lib/judge.mjs path/to/toolshed --step chain/03-reservations
node bench/lib/judge.mjs path/to/combined --step stock/03-audit --case project
node bench/lib/judge.mjs path/to/depot --step stock/03-audit --case multi
```

## Reading a comparison

```sh
node bench/report.mjs passes/c1 passes/r1
node bench/report.mjs passes/c1 passes/r1 --json
```

The report compares the steps every pass completed, in conversation order. It refuses mixed cases, duplicate steps, incompatible setups within a folder or an empty comparison. It flags a partial case even when both sides stopped at the same step. It also names failed steps, and says when the person's plugins could load on one side only or when Claude Code changed account during a pass, which writes its whole context again. Check quality, corrections, messages, incidents and missing counters before interpreting any difference. Repeat **at least twice per side** with the same binary and a machine with spare capacity. A single pair cannot separate variation from a change in cost.

- **Measured cost.** [The cost reader](lib/usage.mjs) counts each request identifier once across the conversation, implementers, subagents and reviewers. It prices input, output, cache reads and writes at five minutes and one hour using [the rate table](lib/prices.mjs). Haiku 5.5 costs more for a prompt above 100,000 tokens, which is decided request by request. An unknown model stops pricing. Subagents of the conversation have their own line, those of a workflow included. The approval line includes requests to show the proposal again. Older passes kept them in the conversation line.
- **Closing difference.** Claude Code records a total when it closes. The difference from the transcript holds the compactions and, for Claude Code alone, the suggested replies. These replies can explain the whole gap on short requests, so compare the measured totals as well. A question mark means the account is still open, includes steps left out of the comparison or fails to match the recorded requests. Older archives can include the costs of a previous session in the same folder. Recheck them against the original transcripts for the pass before quoting a closing total.
- **Compactions and unasked requests.** The report counts the summaries of a full window. It also counts the requests of turns that nobody typed a message for, with their cost: a cache kept alive, a decision that came in, the end of a background task.
- **Pauses, computed.** Only gaps within a conversation count. The chain has seven and the two longer cases have ten. The estimate adds the cost of rewriting the previous context at the one-hour price in place of reading it. It excludes compactions and assumes unchanged work. The first step never inherits the context of an older pass. Nothing is computed for a step preceded by a real pause.
- **Cache experiments.** To reprice a five-minute-cache run with one hour of cache, use `node bench/lib/usage.mjs <transcripts> --hour`. Add `--pause <ISO time>` per simulated return, `--steady` to ignore delays caused by the experiment, or `--kept <path fragment>` for agents whose cache policy stays unchanged.

## Checking without spending

These checks use synthetic data, local tools and reference solutions. The main CI exercises the adapter against the built CLI and a deterministic worker. The Bench workflow also [drives an isolated terminal](subject/README.md#testing-the-terminal-driver) and [replays both eleven-step cases](subject/README.md#replaying-the-long-cases) through the CLI.

```sh
node --test "bench/test/*.test.mjs"
node bench/subject/verify.mjs
```
