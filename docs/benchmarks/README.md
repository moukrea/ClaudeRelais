# What the benchmark measures

[Français](README.fr.md) · [Reading usage](https://moukrea.github.io/ClaudeRelais/en/#savings) · [Design](../proposal.md)

## Eight tickets in the same project

In the latest trial, eight tickets cost **$10.28 with Claude Code alone and $7.78 with Relais 0.18.3** at session close (−24.3%). That is one run per side, and this control is the most expensive of the six we have measured ($7.95 to $10.28, $9.21 on average). Against that average, the difference is **−15.5%**.

Relais cost less in each of the last four pairs. Together they cost $38.26 with Claude Code alone and $32.82 with Relais (−14.2%). All eight runs passed eight steps without corrections. One project cannot predict the cost of other tasks.

| Pair and version  | Claude Code alone (USD) | Relais (USD) | Cost with Relais |
| ----------------- | ----------------------: | -----------: | ---------------: |
| 6 · Relais 0.18.3 |                   10.28 |         7.78 |       24.3% less |
| 5 · Relais 0.18.1 |                    8.93 |         8.32 |        6.8% less |
| 4 · Relais 0.15.1 |                    9.05 |         8.84 |        2.3% less |
| 3 · Relais 0.15.1 |                    9.99 |         7.88 |       21.2% less |

### Cost per ticket, pairs 5 and 6

The columns give the cost of the requests at each step, including approvals. The guide shows pair 6. Percentages use unrounded amounts.

| Ticket            | Claude Code, pair 5 | Relais 0.18.1 | Difference | Claude Code, pair 6 | Relais 0.18.3 | Difference |
| ----------------- | ------------------: | ------------: | ---------: | ------------------: | ------------: | ---------: |
| Loan rules        |               1.244 |         1.169 |      −6.1% |               1.227 |         1.204 |      −1.9% |
| Late fees         |               0.970 |         0.929 |      −4.3% |               1.122 |         0.953 |     −15.0% |
| Reservations      |               1.845 |         1.017 |     −44.9% |               1.222 |         1.086 |     −11.1% |
| Renewals          |               0.734 |         0.858 |     +16.8% |               0.944 |         0.749 |     −20.7% |
| Printable rules   |               0.529 |         0.443 |     −16.3% |               0.645 |         0.507 |     −21.3% |
| Suspensions       |               1.328 |         1.375 |      +3.5% |               1.810 |         1.382 |     −23.6% |
| Account statement |               0.674 |         0.749 |     +11.1% |               0.877 |         0.722 |     −17.6% |
| Loan terms        |               1.207 |         1.109 |      −8.1% |               2.006 |         1.175 |     −41.4% |

With 0.18.1, three of the eight tickets still cost more. With 0.18.3, all eight cost less. These amounts exclude suggested replies, which count at session close.

[Explore the comparison](https://moukrea.github.io/ClaudeRelais/en/#measured-cost) · [Per-step counters](chain.json) · [Protocol and commands](../../bench/README.md)

Each pair starts from the same synthetic tool library. The requests cover loan periods, late fees, reservations, renewals, a printable card, suspensions, a statement and loan terms. Each change must preserve the previous ones. Both sides use Claude Code 2.1.353 with Opus 5.5 at high effort. Each control keeps one conversation open.

### What accounts for the difference in 0.18?

Cost of Relais minus the cost of Claude Code alone, in USD. A negative value means Relais cost less.

| Component          | Pair 5 · 0.18.1 | Pair 6 · 0.18.3 |
| ------------------ | --------------: | --------------: |
| Uncached input     |         +0.0001 |         −0.0002 |
| Cache writes       |         −0.9585 |         −0.1908 |
| Cache reads        |         +0.4040 |         −1.2631 |
| Output             |         −0.3291 |         −0.6201 |
| Closing difference |         +0.2760 |         −0.4256 |
| Total at close     |         −0.6076 |         −2.4998 |

- **Approvals.** Since 0.18.1, Relais integrates the commit as its approval arrives. Each approval takes one request instead of two. The eight approvals cost $0.36 in pair 5 and $0.35 in pair 6, against $0.64 and $0.69 with 0.15.1.
- **Suggested replies.** Claude Code sometimes reads the whole conversation again to suggest the next message in grey. These requests only appear in the closing accounts: $0.40 and $0.43 for the controls, $0.67 with 0.18.1. Relais turns them off since 0.18.2. Without them the difference would be −10.4% for pair 5 and −21.1% for pair 6.
- **First reads.** Since 0.18.3, the model opens the ticket and reads the files in the same request. It did so for all eight tickets. The run made 91 requests, against 110 for its control.

One run per version cannot attribute the difference to each of these changes.

**How they ran.** Both sides ran at the same time on the same machine. Relais started first in pair 5 and Claude Code alone in pair 6. The total of $36.55 includes $35.31 for the four runs at close and $1.24 for independent readers. Three abandoned attempts add $4.83 and stay outside the comparisons:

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

`node bench/run.mjs --side relais --case chain --out passes/r1` previews the eight steps without starting a session. The [protocol](../../bench/README.md) also covers six independent fixes, eleven steps in one repository and the same eleven across two repositories. The [terminal checks](../../bench/subject/README.md#testing-the-terminal-driver) use reference solutions and a stand-in client. Only the `chain` case was measured here with a live model.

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

### What changed between runs

- **Pair 1, Relais 0.13.0.** A new agent starts each ticket. Those agents made 159 requests ($9.99). The conversation added 83 ($3.22). The total of 242 requests covers both roles.
- **Pair 2, Relais 0.14.0.** The original conversation makes the changes in each ticket's worktree. It made all 121 requests. Eight approval exchanges accounted for 19 requests and $0.78 of the $9.14 measured before close. A compaction explains most of the $0.2141 closing difference.
- **Pairs 3 and 4, Relais 0.15.1.** Relais cost 21.2% less in pair 3 and 2.3% less in pair 4. Across both Relais runs, 16 approval messages accounted for 32 requests and $1.33 of the measured cost. The driver sets `RELAIS_REVIEW=chat`. The conversation window has grown since 0.14.0. These runs cannot isolate the effect of that change or measure the cost of the interactive form.
- **Pairs 5 and 6, Relais 0.18.1 and 0.18.3.** Relais cost 6.8% less in pair 5 and 24.3% less in pair 6. Approvals still go through chat, with one request each.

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
