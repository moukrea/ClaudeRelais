# What the benchmark measures

[Français](README.fr.md) · [Reading usage](https://moukrea.github.io/ClaudeRelais/en/#savings) · [Design](../proposal.md)

## Eight tickets in the same project

**The second run cost $9.04 with Claude Code alone and $9.35 with Relais 0.14.0 at session close.** All four runs passed eight steps without a correction. With one run per release and nearly 14% variation between the two controls, these results cannot establish a saving.

Each pair started from the same synthetic tool library. The requests covered loan rules, late fees, reservations, renewals, a printable card, suspensions, a statement and loan terms. Each step had to keep earlier requirements working. Both sides used Claude Code 2.1.353, Opus 5.5 and high effort. Each control kept one conversation open.

| Pair and session  | Requests | Messages typed | Measured USD | At close USD | With pauses, estimated USD |
| ----------------- | -------: | -------------: | -----------: | -----------: | -------------------------: |
| 1 · Claude Code   |       91 |              8 |         7.95 |         7.95 |                      17.05 |
| 1 · Relais 0.13.0 |      242 |             24 |        13.21 |        13.21 |                      17.86 |
| 2 · Claude Code   |       97 |              8 |         9.04 |         9.04 |                      19.20 |
| 2 · Relais 0.14.0 |      121 |             16 |         9.14 |         9.35 |                      18.91 |

[Explore the comparisons](https://moukrea.github.io/ClaudeRelais/en/#measured-cost) · [Per-step counters](chain.json) · [Protocol under review](https://github.com/moukrea/ClaudeRelais/pull/28)

### What changed between the runs

- **0.13.0** started an implementer for each ticket. Those agents made 159 requests ($9.99). The conversation made another 83 ($3.22). The combined 242 requests include both roles.
- **0.14.0** edited the ticket worktrees in the original conversation. All 121 requests came from that conversation. The eight approval exchanges accounted for 19 requests and $0.78 within the $9.14. This is the cost observed between each accepted result and the end of its approval. A different approval flow can change the rest of the session too.
- **0.15.0** offers a local review form for eligible changes and raises the default conversation window. Neither change was active during these runs. Their effect on cost remains unmeasured.

### How to read the numbers

**Measured** counts each distinct request once across all participating sessions during the eight completed steps. The [JSON](chain.json) records token counts and the prices used per million tokens. Multiply each of `input`, `cache5`, `cache60`, `cacheRead` and `output` by its rate, sum and divide by one million. The figures are API equivalents. They do not predict subscription usage.

**At close** uses the totals Claude Code wrote when the relevant sessions closed. That includes a $0.2141 difference during the run with a compaction. The other three differences were below $0.001. The closing totals already include measured requests.

**With pauses** simulates seven gaps longer than one hour. Add the previous conversation context (`leadLast`) times the difference between a one-hour cache write and a read ($8.00 − $0.20 per million tokens) for steps 1 through 7 to the measured total. This estimate holds the work fixed and excludes compactions. No one waited between steps to measure it. An earlier calculation reported $21.27 for the second control because it charged the first step for 265,274 tokens from an older session. Removing that unrelated $2.07 gives $19.20.

**Quality and limits.** Each step passed the cumulative hidden checks, its project's tests and a byte-for-byte rebuild of the distributed files. An independent reader checked the member rules at step six. Reader costs are outside both sides. The first control and both Relais runs each had one interruption. The totals cover completed steps and exclude abandoned attempts. The checks cover this subject only. Repeat both sides on the same release before drawing conclusions.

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
