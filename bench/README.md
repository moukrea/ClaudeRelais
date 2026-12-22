# The benchmark protocol

Does Claude Relais cost less than Claude Code alone for work of the same quality? The runner gives each side the same initial files, requests and corrections. The judge checks the result after each step. The report counts every participating role and flags comparisons that need more evidence.

[Published runs and limitations](../docs/benchmarks/README.md) · [Synthetic projects and criteria](subject/README.md)

## Preview a case for free

Run these commands from the repository root with Node 22 or later. A preview prints the steps, the target repository and the number of words. It creates no files and starts no session.

```sh
node bench/run.mjs --side plain  --case project --out passes/project-c1
node bench/run.mjs --side relais --case multi   --out passes/multi-r1
```

| Case      | Work in each pass                                  | Conversations | Repositories                  |
| --------- | -------------------------------------------------- | ------------: | ----------------------------- |
| `scoped`  | Six independent fixes in the loan service          |             6 | A fresh Toolshed for each fix |
| `chain`   | Eight cumulative requests for the loan service     |             1 | Toolshed                      |
| `project` | All eight loan requests, then three stock requests |             1 | Toolshed with both commands   |
| `multi`   | The same eleven requests, switching projects       |             1 | Toolshed and Depot            |

In `multi`, the stock requests follow loan requests 2, 4 and 6. Both sides work from the parent directory and receive the same short instruction naming the repository. The judge gets only that repository. Changes to the other checkout or its branches stop the pass. In `project`, the stock requests must also keep all eight loan requests working.

Use `--only scoped/01-overdue-boundary` to select one fix. Repeat `--only` for several. A cumulative case can resume from a saved prefix. It refuses to skip a prerequisite. To reproduce the higher-effort variant of the chain, add `--effort xhigh` on both sides. Keep it in separate folders.

## Running a billed pass

Real sessions require Claude Code, Git, tmux and a machine reserved for these throwaway projects. The Relais side also needs `claude-relais` on the path or an explicit `--bin`. Sessions run with permission checks skipped and project commands run with the account's own access. Keep the output folders private and separate from any production checkout.

**Each of the next two commands spends quota.** Each command has its own budget. Two thresholds of $30 allow $60 in total before any overshoot. For a shared budget, subtract the first pass's spending before starting the second side. The runner checks the threshold in API-equivalent USD between steps. The current step can exceed it. The threshold covers completed work, interrupted attempts, the independent reader and closing costs as they become available. A compaction may only appear when the session closes.

```sh
node bench/run.mjs --side plain  --case chain --out passes/c1 --budget 30 --real
node bench/run.mjs --side relais --case chain --out passes/r1 --budget 30 --real
```

- **Preparation.** Use a new folder for each pass. The runner creates the Git repositories, a private tmux server and an isolated store for Relais. It records the client version, model, effort and Relais binary digest. Keep the same account and setup throughout.
- **Messages.** Each side gets the exact text of every request. The runner verifies the recorded text after submitting it once. Questions receive one fixed answer, counted like any other message. The answer is defined in [pass.mjs](lib/pass.mjs).
- **End of a turn.** The transcript must be quiet for 25 seconds. Claude Code must finish its background commands. In Relais, the conversation must also be free and the tickets out of their working states. In Relais, a question in the last paragraph of a reply holds the checks of the ticket under way, so the runner sends the fixed answer. Plain counts the same reply as finished once the project has changed. That extra message is a real cost of Relais and stays in its total.
- **Approval.** The runner uses `RELAIS_REVIEW=chat`. It can approve a matching local proposal by message, asking to see it again if needed. It checks the project, ticket revision, commit and integration branch. It leaves one minute of margin within the one-hour local window or the older 15-minute window. When a request is split into dependent tickets, intermediate approvals can be needed to reach the final result. All approval messages count. The approval uses the words of a full review, so Relais integrates the local commit before the model replies. This protocol measures these chat approvals only. It cannot establish the savings of the interactive form.
- **Interruptions.** The runner leaves trust, sign-in, permission and review dialogs to a person. Claude Code can ask about the project, the separate worktree folder supplied with `--add-dir` or the reader's folder. The runner stops on a paused ticket or a dialog and prints how to attach. After resolving the issue, repeat the same command. Completed steps stay in `pass.json`. An interrupted step receives its request again. Its comparison cost covers only the completed attempt. Inspect the incident and repeat the pass if it affected the result.
- **Spending.** The runner updates `spentUsd` in each conversation's `pass.json` after every step, on an interruption and at closing. Sum these amounts for all six conversations in a full `scoped` pass. A missing request count stops the run before the next step. Inspect the transcript and its accounting before resuming.

## Quality

Each [request](subject/) has hidden tests grouped into criteria and correction sentences written in advance. The judge runs in a temporary copy. It checks all applicable criteria, the project's own tests and the byte-for-byte match between committed artifacts and a fresh build. Each failed round gets one message containing the corresponding sentences. After two rounds of corrections, further failures stay in the report.

An independent reader checks the rules document at loan step 6. A fresh session receives the anonymous project, the question and the rule for answering yes. The correction stays with the judge. The reader cites files and lines. Its cost counts towards the run budget and is excluded from the comparison.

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

The report compares the steps every pass completed, in conversation order. It refuses mixed cases, duplicate steps, incompatible setups within a folder or an empty comparison. It flags a partial case even when both sides stopped at the same step. It also names failed steps. Check quality, corrections, messages, incidents and missing counters before interpreting any difference. Repeat **at least twice per side** with the same binary and a machine with spare capacity. A single pair cannot separate variation from a change in cost.

- **Measured cost.** [The cost reader](lib/usage.mjs) counts each request identifier once across the conversation, implementers, subagents and reviewers. It prices input, output, cache reads and writes at five minutes and one hour using [the rate table](lib/prices.mjs). An unknown model stops pricing. The approval line includes requests to show the proposal again. Older passes kept them in the conversation line.
- **Closing difference.** Claude Code records a total when it closes. The difference from the transcript includes compactions. A question mark means the account is still open, includes steps left out of the comparison or fails to match the recorded requests. Older archives can include the costs of a previous session in the same folder. Recheck them against the original transcripts for the pass before quoting a closing total.
- **Pauses, computed.** Only gaps within a conversation count. The chain has seven and the two longer cases have ten. The estimate adds the cost of rewriting the previous context at the one-hour price in place of reading it. It excludes compactions and assumes unchanged work. The first step never inherits the context of an older pass.
- **Cache experiments.** To reprice a five-minute-cache run with one hour of cache, use `node bench/lib/usage.mjs <transcripts> --hour`. Add `--pause <ISO time>` per simulated return, `--steady` to ignore delays caused by the experiment, or `--kept <path fragment>` for agents whose cache policy stays unchanged.

## Checking without spending

These checks use synthetic data, local tools and reference solutions. The main CI exercises the adapter against the built CLI and a deterministic worker. The Bench workflow also [drives an isolated terminal](subject/README.md#testing-the-terminal-driver) and [replays both eleven-step cases](subject/README.md#replaying-both-long-cases) through the CLI.

```sh
node --test "bench/test/*.test.mjs"
node bench/subject/verify.mjs
```
