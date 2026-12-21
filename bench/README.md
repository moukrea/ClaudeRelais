# The benchmark protocol

Does claude-relais do the same work for less than Claude Code used alone, at equal quality? This folder holds what is needed to answer again after each change: a synthetic subject, the rules both sides are held to, and the tools that read cost and judge quality.

Nothing here runs a model unless you ask for it with `--real`. Checking the subject and the tools is free.

## What is in place

| Part                                                                              | File            | State    |
| --------------------------------------------------------------------------------- | --------------- | -------- |
| Synthetic subject: a seed project, a chain of steps, scoped tickets, hidden tests | `subject/`      | in place |
| Cost reader: transcripts to requests, tokens and dollars                          | `lib/usage.mjs` | in place |
| Judge: hidden tests, built artifact, correction sentences                         | `lib/judge.mjs` | in place |
| Runner: leads one side through one case                                           | `run.mjs`       | in place |
| Report: compares passes                                                           | `report.mjs`    | in place |

## The cases

Each case compares one way of working with Claude Code alone to the same work handed to claude-relais.

| Case            | Claude Code alone                                                                        | claude-relais                                    |
| --------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `scoped`        | Each small ticket alone, model and effort fixed in advance                               | Each ticket alone, Relais picks model and effort |
| `chain`         | One subject from start to finish in one session, steps one after another within the hour | One conversation, one ticket per step            |
| `chain`, paused | The same with more than one hour before each step                                        | The same                                         |
| `chain-xhigh`   | The same chain at the highest effort                                                     | The same chain                                   |
| `project`       | Several subjects in a row in one session, compactions included                           | One conversation, one ticket per step            |
| `multi`         | Several projects led from one long session                                               | Several projects led by one orchestrator         |

The runner leads `chain` and `scoped` today, at any effort (`--effort xhigh` gives `chain-xhigh`). `project` and `multi` need a second subject and are not driven yet.

The paused variant is computed from the chained pass, not run: the context a session carries at the start of a step is written again at the one-hour price instead of being read. A pass can also be run with `FORCE_PROMPT_CACHING_5M=1` on both sides and more than five minutes before each step, which makes every step start cold without waiting an hour. Its raw total is not the price a subscriber pays: a long test run inside a step then empties the cache too, which weighs on whoever carries the larger context. `node bench/lib/usage.mjs <transcripts> --hour --pause <start of a step>…` prices the same requests as with one hour of cache, and without `--pause`, as steps chained within the hour. `--steady` leaves out the silences that come from the measurement itself, such as the other side's turn or the wait for a calm machine. Every computed figure is labelled as computed.

## Conduct

- **The same message.** Each step has one message, written before any pass. Both sides receive it word for word. The person types nothing else.
- **Questions.** A question from either side gets one fixed sentence: "Follow the document and the message; where they say nothing, take the simplest." It is counted.
- **Same means.** Both sides start with the same project and the same commands. What one side is told about the project, the other is told too: in the project's instructions for one, in the recipe for the other.
- **When a step is over.** For Claude Code alone: the turn has ended, no background command of the session is still running, and the transcript has been quiet for 25 seconds. For claude-relais: the conversation is free and the ticket has left its working states.
- **Corrections.** After judging, each failed criterion gets its sentence, written in advance: what fails and what is expected, never a word about code or tests. All sentences go in one message. Two rounds at most.
- **Approval.** On the claude-relais side, a delivery is approved in the conversation, after judging: one message for a recent proposal, otherwise a request to see it and then the approval. Allow one hour for an explicitly local commit and 15 minutes on older binaries, with a minute to spare. The runner sets `RELAIS_REVIEW=chat` and never answers a terminal form. It counts every approval message and reports the conversation requests during those turns separately. A pass in this mode measures the chat path only.

## Cost

- **Source.** The transcripts Claude Code keeps, one request per message identifier, at list prices: input, output, cache reads, and cache writes for five minutes and for one hour. `lib/prices.mjs` holds the prices; a model missing there is refused.
- **Scope.** Every session a side started: the single session on one side; the orchestrator, each agent and each reviewer on the other.
- **Per step.** Requests, output tokens, context at both ends and at its peak. On the claude-relais side, by role, with chat approvals separated from the rest of the conversation. The approval line includes requests to show the delivery again. Older passes included those requests in the conversation line.
- **Set apart.** An outside event (an account change rewrites every open session), a mistake in the setup, or an effect of the machine is set apart with its proof in the transcript. Raw and corrected totals are both given.
- **Compactions.** The request that summarises a conversation is in no transcript line. Claude Code writes its own account as a session closes, and that account holds it. The runner closes every session, and the report gives the difference on its own line and the total with it. The larger a session grows, the more it weighs.

```sh
node bench/lib/usage.mjs ~/.claude/projects/<project> --from 2026-01-01T10:00:00Z --to 2026-01-01T11:00:00Z
```

## Quality

- **Hidden tests.** Written from the message, never from a solution. The sessions never see them. A test that asks for what neither the message nor the project's documents say is removed for both sides.
- **A reader for what no test can settle.** A fresh session with no context reads an anonymous copy and answers yes or no with a file and a line. The rule for yes is written before the first pass, and a doubt is a no only if the reader shows the case.
- **The rest.** The project's own tests pass, and a built artifact committed with the sources is identical, byte for byte, to a fresh build.
- **Counted.** Corrections asked of each side, and findings outside the criteria.

```sh
node bench/lib/judge.mjs <delivered project> --step chain/03-reservations
```

The judge works on a copy of the project, runs no model, and ends with the one message to send when something fails. It exits with 0 when everything is met, 1 when something fails, and 3 when only the reader's answer is missing (`--reader yes` or `--reader no` gives it).

## A valid pass

- One account for the whole pass.
- No change of binary during a pass.
- At least two passes per side, to tell variation from change.
- A machine with room to spare: a saturated disk or a queue for a shared test bench changes durations, and pushes approvals out of the cache window.
- Judge quickly: a slow judge measures the judge.

## Running a pass

```sh
node bench/run.mjs --side plain --case chain --out passes/c1                        # says what it would do
node bench/run.mjs --side plain --case chain --out passes/c1 --budget 30 --real     # billed
node bench/run.mjs --side relais --case chain --out passes/r1 --budget 30 --real    # billed
node bench/report.mjs passes/c1 passes/r1
```

- **Sessions.** Real interactive sessions run in a private tmux server, typed into as a person would. Both sides work without permission prompts, in a throwaway project and, for claude-relais, a throwaway store.
- **Budget.** It is checked between steps: the step under way is finished, the next one does not start.
- **What it leaves to you.** The runner never answers a dialog (folder trust, sign-in). It stops, shows the screen and how to attach to the session. So does a paused ticket. Once it is settled, the same command takes the pass up at the step that was not finished, and the incident stays in `pass.json`.
- **A step taken up again** is sent its message again. Its first attempt is not in its cost: leave that step out, or start a new pass.
- **The reader** is one more session. Its cost is kept out of both sides.

## Checking without spending

```sh
node bench/subject/verify.mjs   # the subject is sound: each step fails before its solution and passes after
node --test "bench/test/*.test.mjs"          # the tools read what they claim to read
```
