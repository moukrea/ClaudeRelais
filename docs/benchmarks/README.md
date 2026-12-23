# What the benchmark measures

[Français](README.fr.md) · [Reading usage](https://moukrea.github.io/ClaudeRelais/en/#savings) · [Design](../proposal.md)

## Eight tickets in the same project

In the latest trial, eight tickets cost **$9.82 with Claude Code alone and $6.18 with Relais 0.20.0** at session close (−37.1%). That is one run per side. The seven controls we have measured cost $7.95 to $9.99, $9.24 on average. Against that average, the difference is **−33.2%**.

Relais cost less in each of the last five pairs. Together they cost $47.70 with Claude Code alone and $39.00 with Relais (−18.2%). All ten runs passed eight steps without corrections. One project cannot predict the cost of other tasks.

| Pair and version  | Claude Code alone (USD) | Relais (USD) | Cost with Relais |
| ----------------- | ----------------------: | -----------: | ---------------: |
| 7 · Relais 0.20.0 |                    9.82 |         6.18 |       37.1% less |
| 6 · Relais 0.18.3 |                  9.90 ¹ |         7.78 |       21.4% less |
| 5 · Relais 0.18.1 |                    8.93 |         8.32 |        6.8% less |
| 4 · Relais 0.15.1 |                    9.05 |         8.84 |        2.3% less |
| 3 · Relais 0.15.1 |                    9.99 |         7.88 |       21.2% less |

¹ This control closed at $10.28. The account that measured it had an online memory of its own, about 12,700 tokens in every request, and Relais did not load it. We take off its estimated cost, $0.38 (`memoryUsd`). Until this was found, we published a saving of 24.3% for this pair. The benchmark now turns that memory off on both sides.

### Cost per ticket, pairs 6 and 7

The columns give the cost of the requests at each step, including approvals. The guide shows pair 7. Percentages use unrounded amounts.

| Ticket            | Claude Code, pair 6 | Relais 0.18.3 | Difference | Claude Code, pair 7 | Relais 0.20.0 | Difference |
| ----------------- | ------------------: | ------------: | ---------: | ------------------: | ------------: | ---------: |
| Loan rules        |               1.227 |         1.204 |      −1.9% |               1.334 |         0.912 |     −31.6% |
| Late fees         |               1.122 |         0.953 |     −15.0% |               1.080 |         0.843 |     −21.9% |
| Reservations      |               1.222 |         1.086 |     −11.1% |               1.310 |         0.861 |     −34.3% |
| Renewals          |               0.944 |         0.749 |     −20.7% |               1.031 |         0.608 |     −41.0% |
| Printable rules   |               0.645 |         0.507 |     −21.3% |               0.557 |         0.313 |     −43.8% |
| Suspensions       |               1.810 |         1.382 |     −23.6% |               1.814 |         1.074 |     −40.8% |
| Account statement |               0.877 |         0.722 |     −17.6% |               1.001 |         0.671 |     −32.9% |
| Loan terms        |               2.006 |         1.175 |     −41.4% |               1.279 |         0.892 |     −30.2% |

With 0.18.1, three of the eight tickets still cost more. With 0.18.3 and 0.20.0, all eight cost less. These amounts exclude suggested replies, which count at session close. Those of the control of pair 6 include its online memory, about $0.05 per ticket.

[Explore the comparison](https://moukrea.github.io/ClaudeRelais/en/#measured-cost) · [Per-step counters](chain.json) · [Protocol and commands](../../bench/README.md)

Each pair starts from the same synthetic tool library. The requests cover loan periods, late fees, reservations, renewals, a printable card, suspensions, a statement and loan terms. Each change must preserve the previous ones. Both sides use Claude Code 2.1.353, or 2.1.355 in pair 7, with Opus 5.5 at high effort. Each control keeps one conversation open.

### What accounts for the difference since 0.18?

Cost of Relais minus the cost of Claude Code alone, in USD. A negative value means Relais cost less. Pair 6 keeps the raw cost of its control.

| Component          | Pair 5 · 0.18.1 | Pair 6 · 0.18.3 | Pair 7 · 0.20.0 |
| ------------------ | --------------: | --------------: | --------------: |
| Uncached input     |         +0.0001 |         −0.0002 |         −0.0004 |
| Cache writes       |         −0.9585 |         −0.1908 |         −0.4327 |
| Cache reads        |         +0.4040 |         −1.2631 |         −1.9546 |
| Output             |         −0.3291 |         −0.6201 |         −0.8438 |
| Closing difference |         +0.2760 |         −0.4256 |         −0.4149 |
| Total at close     |         −0.6076 |         −2.4998 |         −3.6463 |

- **Requests.** Since 0.20.0, the first command of a message opens its ticket: the model calls no tool for it and copies nothing. The run made 70 requests, against 107 for its control. Its conversation ended at 227,000 tokens instead of 294,000. That is where most of the cache reads went.
- **Approvals.** Each approval took one request with 0.18, or $0.36 and $0.35 for all eight. Since 0.19.0, “I reviewed and approve” integrates a local commit without any. The benchmark types those words. A plain “yes” still takes one request.
- **Suggested replies.** Claude Code sometimes reads the whole conversation again to suggest the next message in grey. These requests only appear in the closing accounts: $0.40, $0.43 and $0.41 for the controls, $0.67 with 0.18.1. Relais turns them off since 0.18.2. Without them the difference would be −10.4% for pair 5, −21.1% for pair 6 and −34.4% for pair 7.

One run per version cannot attribute the difference to each of these changes.

**How they ran.** In pairs 5 and 6 both sides ran at the same time on the same machine. Relais started first in pair 5 and Claude Code alone in pair 6. In pair 7 Relais ran eight hours after its control, on the same machine and account. The three pairs cost $53.04: $51.31 for the six runs at close and $1.73 for independent readers. Three abandoned attempts of pairs 5 and 6 add $4.83 and stay outside the comparisons:

- a control stopped by the driver, which took a suggested reply for a dialog ($1.20);
- a run with 0.18.2, stopped because that version lost the shared cache and read the wrong folder ($2.53). 0.18.3 fixes both defects;
- its control, cut off by the network ($1.10).

Each side then started again from scratch.

### Two runs per side with 0.15.1

On average, the eight tickets cost $9.52 with Claude Code alone and $8.36 with Relais 0.15.1 (−12.2%).

We reversed the order in pair 4 so each side went first once. The table follows the actual sequence. The total cost of $36.67 in API equivalents includes $35.77 for both sides at close and $0.90 for independent readers.

| Order and session | At close USD | Reader USD | Total USD |
| ----------------- | -----------: | ---------: | --------: |
| 1 · Claude Code   |       9.9936 |     0.2226 |   10.2162 |
| 2 · Relais        |       7.8799 |     0.2259 |    8.1058 |
| 3 · Relais        |       8.8425 |     0.2218 |    9.0642 |
| 4 · Claude Code   |       9.0549 |     0.2273 |    9.2822 |

**Checks.** At each step the benchmark runs cumulative hidden checks, runs the project's own tests and compares the distributed files with a fresh build byte for byte. At step six an independent reader gets an anonymous copy of the project and checks the rules for members. The reader counts toward the benchmark budget and stays outside the comparison. The starting project, requests and criteria match the first two pairs. The reader now gets the instructions in the message.

**Interruptions.** In pair 3 the terminal driver stopped twice on the `/exit` suggestion. After the reader reviewed step six of the control, we kept the original verdict, verified the exact delivery and continued with step seven. At the end of the Relais run we recovered the accounts after shutdown. No request was repeated. Both driver fixes affect session shutdown only. Pair 4 uses both fixes. In the two historical pairs, the first control and both Relais runs each had one interruption. Their totals cover completed steps and exclude abandoned attempts.

### What accounts for the difference in 0.15.1?

Each amount is the cost of Relais minus the cost of Claude Code alone in USD. A negative value means Relais cost less.

| Component          |  Pair 3 |  Pair 4 | Average |
| ------------------ | ------: | ------: | ------: |
| Uncached input     | +0.0001 | +0.0003 | +0.0002 |
| Cache writes       | −0.5647 | −0.2025 | −0.3836 |
| Cache reads        | −0.4733 | +0.5409 | +0.0338 |
| Output             | −1.0757 | −0.5510 | −0.8133 |
| Closing difference | −0.0002 | −0.0002 | −0.0002 |
| Total at close     | −2.1137 | −0.2125 | −1.1631 |

Claude Code alone made 201 requests. Relais made 233, including 32 for approvals. Across both runs, Relais generated 81,333 fewer output tokens. That accounts for $1.63 of the $2.33 difference. In pair 4, cache reads cost $0.54 more with Relais, offsetting almost all of the $0.55 saved on output.

Relais cost less on 13 of the 16 steps compared and more on the other three. Steps in the same session share context. There are two runs per side for assessing variability.

**The three higher costs** occurred in pair 4 on the printable card (+$0.098), suspensions (+$0.153) and the statement (+$0.086). The same card cost $0.068 less with Relais in pair 3. In pair 4, the approval for that card cost $0.088. Removing that entire amount while holding the work fixed would still leave about $0.010 of additional cost.

**Approvals in chat.** Across both runs with Relais 0.15.1, each of the sixteen approvals took two requests. Reading 5,728,015 cached tokens cost $1.15, or 86.4% of the approval cost. The `approvalTokens` counts let you check that figure. An approval averaged $0.047 on the first ticket and $0.116 on the last. Changing how a delivery is approved can also affect the rest of the conversation.

### Reading the numbers

**Measured** counts each distinct request once across all participating sessions during the eight completed steps. The [JSON file](chain.json) provides the counts and the chosen rates per million tokens. Multiply each of `input`, `cache5`, `cache60`, `cacheRead` and `output` by its rate, sum and divide by one million. Totals already include approval costs. These API equivalents cannot predict subscription usage.

**At close** uses the totals Claude Code wrote when the relevant sessions closed. They already include measured requests and compactions. From pair 5 on, they also include suggested replies. From pair 3 on, `order` is the run order and `spentUsd` includes the closing total and the reader (`readerUsd`). Averages and differences use unrounded numbers.

**With pauses** simulates seven gaps longer than one hour. Add the previous conversation context (`leadLast`) times the difference between a one-hour cache write and a read ($8.00 − $0.20 per million tokens) for steps 1 through 7 to the measured total. This estimate holds the work fixed and excludes compactions. No one waited between steps to measure it. An earlier calculation reported $21.27 for the second control because it charged the first step for 265,274 tokens from an older session. Removing that unrelated $2.07 gives $19.20.

### Replaying the case

`node bench/run.mjs --side relais --case chain --out passes/r1` previews the eight steps without starting a session. The [protocol](../../bench/README.md) also covers six independent fixes, eleven steps in one repository and the same eleven across two repositories. The [terminal checks](../../bench/subject/README.md#testing-the-terminal-driver) use reference solutions and a stand-in client. Six cases were measured with a live model: `chain` here, then `everyday`, `long`, `heavy`, `orchestration` and `backlog` [below](#other-ways-of-working). The others were not.

### Run history and simulated pauses

| Pair and session  | Requests | Messages typed | Measured USD | At close USD | With pauses, estimated USD |
| ----------------- | -------: | -------------: | -----------: | -----------: | -------------------------: |
| 1 · Claude Code   |       91 |              8 |         7.95 |         7.95 |                      17.05 |
| 1 · Relais 0.13.0 |      242 |             24 |        13.21 |        13.21 |                      17.86 |
| 2 · Claude Code   |       97 |              8 |         9.04 |         9.04 |                      19.20 |
| 2 · Relais 0.14.0 |      121 |             16 |         9.14 |         9.35 |                      18.91 |
| 3 · Claude Code   |      104 |              8 |         9.99 |         9.99 |                      20.33 |
| 3 · Relais 0.15.1 |      112 |             16 |         7.88 |         7.88 |                      16.75 |
| 4 · Claude Code   |       97 |              8 |         9.05 |         9.05 |                      19.28 |
| 4 · Relais 0.15.1 |      121 |             16 |         8.84 |         8.84 |                      18.30 |
| 5 · Claude Code   |       76 |              8 |         8.53 |         8.93 |                      18.20 |
| 5 · Relais 0.18.1 |       88 |             16 |         7.65 |         8.32 |                      17.21 |
| 6 · Claude Code   |      110 |              8 |         9.85 |        10.28 |                      20.27 |
| 6 · Relais 0.18.3 |       91 |             16 |         7.78 |         7.78 |                      17.03 |
| 7 · Claude Code   |      107 |              8 |         9.41 |         9.82 |                      19.78 |
| 7 · Relais 0.20.0 |       70 |             16 |         6.18 |         6.18 |                      14.05 |

### What changed between runs

- **Pair 1, Relais 0.13.0.** A new agent starts each ticket. Those agents made 159 requests ($9.99). The conversation added 83 ($3.22). The total of 242 requests covers both roles.
- **Pair 2, Relais 0.14.0.** The original conversation makes the changes in each ticket's worktree. It made all 121 requests. Eight approval exchanges accounted for 19 requests and $0.78 of the $9.14 measured before close. A compaction explains most of the $0.2141 closing difference.
- **Pairs 3 and 4, Relais 0.15.1.** Relais cost 21.2% less in pair 3 and 2.3% less in pair 4. Across both Relais runs, 16 approval messages accounted for 32 requests and $1.33 of the measured cost. The driver sets `RELAIS_REVIEW=chat`. The conversation window has grown since 0.14.0. These runs cannot isolate the effect of that change or measure the cost of the interactive form.
- **Pairs 5 and 6, Relais 0.18.1 and 0.18.3.** Relais cost 6.8% less in pair 5 and 21.4% less in pair 6, without the online memory of its control. Approvals still go through chat, with one request each.
- **Pair 7, Relais 0.20.0.** Relais cost 37.1% less. Tickets open without a tool call and the eight approvals took no request.

## Other ways of working

Measured with Relais 0.20.0, on Claude Code 2.1.355. One or two runs per side give an order of magnitude, not a proof. A percentage appears only when the two ranges do not overlap and both sides passed the same share of steps. With a single run on each side, the gap must also reach 15%.

| Use                            | Model and effort |              Claude Code alone |                    With Relais |    Cost with Relais | Without suggested replies or compactions |        Steps passed |
| ------------------------------ | ---------------: | -----------------------------: | -----------------------------: | ------------------: | ---------------------------------------: | ------------------: |
| Short requests and questions   |   Opus 5.6, high | $1.47 (2 runs, $1.43 to $1.52) |                  $1.17 (1 run) |            21% less |                                  6% less |   18 of 18 · 9 of 9 |
| Short requests and questions   |  Opus 5.6, xhigh | $1.61 (2 runs, $1.55 to $1.67) |                  $1.40 (1 run) |            13% less |                                  6% less |   18 of 18 · 9 of 9 |
| Short requests and questions   |    Opus 5.6, max |                  $3.46 (1 run) |                  $1.97 (1 run) |            43% less |                                 36% less |     9 of 9 · 9 of 9 |
| Short requests and questions   |    Opus 5.6, low | $1.28 (2 runs, $1.28 to $1.28) |                  $1.07 (1 run) |            16% less |                      no clear difference |   18 of 18 · 9 of 9 |
| Short requests and questions   |  Fable 5.2, high |                  $3.14 (1 run) |                  $2.78 (1 run) |      not comparable |                           not comparable |     8 of 9 · 9 of 9 |
| Short requests and questions   | Sonnet 5.6, high | $0.71 (2 runs, $0.69 to $0.73) | $0.60 (2 runs, $0.60 to $0.61) |            15% less |                      no clear difference | 18 of 18 · 18 of 18 |
| Short requests and questions   |   Haiku 5.5, low | $0.09 (2 runs, $0.07 to $0.11) | $0.06 (2 runs, $0.06 to $0.07) |      not comparable |                           not comparable | 14 of 18 · 18 of 18 |
| Work in parallel               |   Opus 5.6, high | $2.99 (2 runs, $2.54 to $3.43) | $2.47 (2 runs, $2.39 to $2.54) | no clear difference |                      no clear difference |     4 of 4 · 4 of 4 |
| Thirteen pieces in one message |   Opus 5.6, high |                  $3.46 (1 run) |                  $3.24 (1 run) | no clear difference |                      no clear difference |     2 of 2 · 2 of 2 |
| Conversation already heavy     |   Opus 5.6, high |                  $6.42 (1 run) |                  $6.19 (1 run) | no clear difference |                      no clear difference |     3 of 3 · 3 of 3 |
| Long conversation              |   Opus 5.6, high |                  $9.20 (1 run) |                  $7.66 (1 run) |            17% less |                      no clear difference | 17 of 17 · 17 of 17 |
| Eight related tickets          |   Haiku 5.5, low | $1.13 (3 runs, $1.01 to $1.22) |                  $0.29 (1 run) |            74% less |                                 75% less |   24 of 24 · 8 of 8 |

Relais turns off the replies that Claude Code suggests in grey. This explains at least half of the gap on short requests, except at max effort. `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false` gives this saving without Relais.

- **Short requests and questions.** Twelve messages in nine steps: vague reports, questions, changes of mind, a push, French. Relais passes all nine steps with every model.
- **Long conversation.** Seventeen steps, with the context window brought down to 160,000 tokens on both sides to cause several compactions.
- **Conversation already heavy.** A conversation that already holds 280,000 tokens, then two large changes.
- **Work in parallel.** Four pieces handed to the subagents of Claude Code, then a follow-up. These subagents make up more than half of the cost, and Relais changes nothing there. Four older controls, with the memory of the account, cost $2.31 to $2.97: no saving is shown here.
- **Thirteen pieces in one message.** A whole release asked for at once, then one more request.
- **Eight related tickets, with Haiku.** The run detailed above, with the smallest model at the lowest effort. Haiku costs five times more past 100,000 tokens of context, which the run with Relais never reached.

“Without suggested replies or compactions” compares only the requests of the transcripts. The [counters of every run](usages.json) are published, failed steps included. Neither side has plugins or online memory. They ran on the same machine, a few hours apart.

### A list left to two devices

The same release of thirteen changes, asked for in one message, then left to two devices with nobody at the keyboard. Opus 5.6, one run for each row, [counters](list.json) included.

| Way of working                                           |      Cost | The conversation's share |   Time | Criteria met |
| -------------------------------------------------------- | --------: | -----------------------: | -----: | -----------: |
| Relais 0.22.0, one ticket asked for each change          |     $7.52 |                    $0.89 | 19 min |     62 of 62 |
| Relais 0.22.0, as the conversation sees fit: 13 tickets  |     $8.26 |                    $0.89 | 21 min |     62 of 62 |
| **Instructions of 0.22.2, as it sees fit: 4 tickets**    | **$5.52** |                    $0.93 | 14 min |     62 of 62 |
| Claude Code alone, one session for each change, in a row |     $8.46 |                        – | 22 min |     62 of 62 |

Since 0.22.2, the conversation puts in one ticket what changes the same files or comes one after the other. It keeps one ticket for each subject if you ask for that. Five more lists, written from the same message and not run, confirm it: eleven tickets both times with 0.22.0, three both times with the new instructions, and thirteen when the message asks for them one by one.

**One conversation still costs less.** The same message cost $3.06 and $3.08 there with Relais, $3.09 and $3.23 without, at a higher effort: a single session reads the project. A list frees the conversation, is shared between devices or waits for a date. It is not a way to spend less.

## Earlier benchmarks

**Archived 0.1 results.** These trials predate the Rust CLI and interactive sessions in Jaunt and tmux. They explain the express route. They do not measure version 0.2. To evaluate the current version, repeat the scenarios with a dedicated budget and include the conversation.

## A complete conversation

**One synthetic fix, three paired runs.** Each run used Claude Code 2.1.346, `claude-opus-5-5` at high effort, a fresh Git clone and the same request in French. It asked to preserve a zero price, return null for a missing price, preserve the error when the product itself is missing, and run `node --test` with the existing tests unchanged. All six edits were identical. [Session totals](conversation.json) exclude code and transcripts.

| Pair | Claude Code tokens | Relais tokens | Claude Code USD | Relais USD |
| ---- | -----------------: | ------------: | --------------: | ---------: |
| 1    |             29,745 |        19,185 |       0.0364024 |  0.0308900 |
| 2    |             29,656 |        19,242 |       0.0345504 |  0.0318218 |
| 3    |             30,513 |        19,142 |       0.0419578 |  0.0304656 |

The median of the three relative reductions is **35.50% for tokens and 15.14% for API-equivalent cost**. Each pair compares the complete request and reply, including cache reads and writes. No lead or worker call is missing. This is a narrow case with a warm cache. It does not meet the broader three-case benchmark design below.

- Both used the streaming CLI with a host for interactive prompts, eight turns and a $0.30 session limit. Personal extensions, memory and tool search were disabled. Claude Code had read, search, write and shell tools, with explicit authorisation of the requested shell commands. It edited the file and ran the test. Its exploratory commands also looked for nonexistent project files. It checked the missing-product error separately. It did not create a commit.
- The Relais orchestrator had file tools and ticket tools. On a dedicated test device, the prompt hook supplied the single clean named file and checked for overlapping work. The orchestrator supplied the exact replacement in the ticket. The runner applied it in a worktree, ran the tests in Bubblewrap and integrated the reviewed commit locally after a positive form response. The form was answered through the CLI host. The terminal UI was tested separately against a loopback provider. There was no additional implementation call.
- An independent check compared both files byte for byte, verified the unchanged tests and probed zero, positive, negative, fractional and missing prices plus missing products. Each solution retained the original exception for a missing product. These checks cover only this contract.

### When a short change costs more

In an earlier trial with a shorter request, a normal chat approval took the total from 19,347 to **40,265 tokens**. Before reusing the proposed edit, Relais needed **52,168**. A Claude Code run used **29,575**. Another exploratory pair had a denied shell command in the control and a Relais edit that also accepted a missing product. We tightened the instructions and checked that case independently in the three pairs above. The trials used different cache states and permission settings. We keep those exploratory results separate.

## Comparing implementers

On 14 December 2026, Claude Code 2.1.346 with `claude-opus-5-5` at `high` effort passed all 36 runs in the [final benchmark](bench-v3.json). **The express patch used 84.76% fewer tokens and cost 64.07% less in API equivalents** in paired medians against the implementer with tools. These are nine comparisons of small synthetic jobs. They cover execution only. Subscription usage, long interactive conversations and a full working month were outside this test.

## Recheck without inference

Run in the installation directory.

```sh
claude-relais report docs/benchmarks/bench-v2.json
claude-relais report docs/benchmarks/bench-v3.json
claude-relais report docs/benchmarks/bench-v3.json --json
node --test tests/metrics.test.mjs
```

| Final arm                               | Passed | Total requests | Median tokens | Median USD | Median time | Cost saving vs R |
| --------------------------------------- | -----: | -------------: | ------------: | ---------: | ----------: | ---------------: |
| T · control with tools                  |    9/9 |             48 |        19,739 |   0.033336 |    10.591 s |           −3.15% |
| R · same task with Relais settings      |    9/9 |             49 |        19,685 |   0.032190 |     9.071 s |         Baseline |
| X · express ticket, direct patch        |    9/9 |              9 |         3,342 |   0.016463 |     6.949 s |          +64.07% |
| V · separate scoping and implementation |    9/9 |             69 |        37,354 |   0.057181 |    16.625 s |          −77.63% |

A positive value means a saving. Pair each run with R for the same case and repetition, compute `1 − measurement / baseline` and take the median of those ratios. Dividing two medians is a different statistic. Nine X runs used **30,404 tokens and $0.1557634**, versus **219,545 tokens and $0.3880464** for R. The saving on aggregate cost was 59.86%. The paired median time fell by 44.52%. The data retains a 115.788-second control outlier.

| Case                                       | Median tokens R | Median tokens X | Median USD R | Median USD X |
| ------------------------------------------ | --------------: | --------------: | -----------: | -----------: |
| Singular and plural                        |          19,094 |           2,911 |     0.025471 |     0.008983 |
| Pagination, limits and immutability        |          19,685 |           3,342 |     0.032190 |     0.016463 |
| Normalization and search across four files |          36,356 |           3,870 |     0.070535 |     0.024803 |

## Method and limitations

These archived trials used [the original French prompts and fixtures](https://github.com/moukrea/ClaudeRelais/tree/57d63ca/src/local). The current benchmark uses English. The comparison excludes the interactive conversation that requested the work. Use `usage --relais` to include it in your own measurements.

- The [fixtures](../../crates/relais/resources/scenarios.json) give each arm the same criteria. Each case runs three times with rotating arm order, a fresh repository and a new store. Visible tests remain unchanged. The runner adds hidden assertions after the answer, including invalid inputs, frozen arrays and limits. Commands run under Bubblewrap. The assertions are available for inspection in this repository.
- **T and R** in these trials used the same non-interactive CLI, file tools, checks and effort. T drops the Relais cache, window and Bash output settings. Both isolate personal settings, extensions and MCP. T is a controlled comparison. Individual Claude Code setups differ. Both used one-hour cache writes here. R alone saved little volume on these cases.
- **X** receives the required files and returns exact replacements without tools. The launcher limits context, validates the response, checks the base and runs the tests. All nine completed in a single request. The [first full run](bench-v2.json) also passed 36/36. Its X used tools and reduced cost by 21.55% while **increasing token volume by 4.59%** in paired medians. That result led to the patch path. Use `init --no-patch` to test tool-based express work.
- **V** forces a short, read-only scoping session before implementation. This isolates the cost of splitting small tasks. It says little about longer projects. The launcher does not start a separate scoping session routinely.
- Volume includes uncached input, cache reads, five-minute and one-hour writes and output. Cost comes from the CLI's `total_cost_usd`. Prices differ by category. Missing peak readings are stored as zero and excluded from comparisons. Durations include fixture checks and service variability. V includes scoping cost.
- The [report](../../crates/relais/src/commands/report.rs) checks IDs, pairing and total cost. It exposes failures and interventions. The acceptance rule requires at least three cases and three R repetitions each, at least 15% cost improvement and twice the estimated noise, lower token volume and no case with a median slowdown over 25%. Noise is the largest median absolute relative deviation from a case's R median, 1.25% here. This rule provides no confidence interval.
- The sample is small. Cache sharing, model variance, execution order and simple contracts limit conclusions. Passing these assertions does not establish quality for complex features, visual work, operations or security.

The two complete benchmarks cost $1.6762154 and $1.5622156 in API equivalents. A separate red-to-green run passed in four requests, $0.0866608 and two green checks. Exploratory and incomplete trials are excluded from comparisons.

## Test a different environment

```sh
# This consumes Claude quota. Choose a new output file.
claude-relais bench --real --model claude-opus-5-5 --budget 4.5 --runs 3 --output my-benchmark.json
claude-relais report my-benchmark.json
```

Restrict the sample with `--only singular`, `--only limits`, `--only routing` or `--arms RX`. New trials use interactive sessions. The runner stops trials based on usage reported by Claude Code. A response in flight can exceed the threshold. Leave headroom. Result files contain per-trial metrics and the runtime type without prompts or code.

`npm run test:terminal` exercises real terminals with a local synthetic provider. Use it to verify a resume or a permission prompt. It provides no pricing evidence. Even the size of the data sent can be misleading. A shorter output can trigger an extra read.

For a real evaluation, keep a control group, assess quality blind and compare similar scope, risk and checks. Track repeated edits, resume costs, tool fallback, human review effort and elapsed time. Reject any quality regression, a slowdown over 25% or a degradation in direct work over 5%. At 5–15% savings, decide based on actual human time saved.
