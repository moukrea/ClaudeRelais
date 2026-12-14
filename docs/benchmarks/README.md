# What the benchmark measures

[Français](README.fr.md) · [Reading usage](https://moukrea.github.io/ClaudeRelais/en/#savings) · [Design](../proposal.md)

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

- The [fixtures](../../src/local/cases.ts) give each arm the same criteria. Each case runs three times with rotating arm order, a fresh repository and a new store. Visible tests remain unchanged. The runner adds hidden assertions after the answer, including invalid inputs, frozen arrays and limits. Commands run under Bubblewrap. The assertions are available for inspection in this repository.
- **T and R** use the same non-interactive CLI, file tools, checks and effort. T drops the Relais cache, window and Bash output settings. Both isolate personal settings, extensions and MCP. T is a controlled comparison. Individual Claude Code setups differ. Both used one-hour cache writes here. R alone saved little volume on these cases.
- **X** receives the required files and returns exact replacements without tools. The launcher limits context, validates the response, checks the base and runs the tests. All nine completed in a single request. The [first full run](bench-v2.json) also passed 36/36. Its X used tools and reduced cost by 21.55% while **increasing token volume by 4.59%** in paired medians. That result led to the patch path. Use `init --no-patch` to test tool-based express work.
- **V** forces a short, read-only scoping session before implementation. This isolates the cost of splitting small tasks. It says little about longer projects. The launcher does not start a separate scoping session routinely.
- Volume includes uncached input, cache reads, five-minute and one-hour writes and output. Cost comes from the CLI's `total_cost_usd`. Prices differ by category. Missing peak readings are stored as zero and excluded from comparisons. Durations include fixture checks and service variability. V includes scoping cost.
- The [report](../../src/local/report.ts) checks IDs, pairing and total cost. It exposes failures and interventions. The acceptance rule requires at least three cases and three R repetitions each, at least 15% cost improvement and twice the estimated noise, lower token volume and no case with a median slowdown over 25%. Noise is the largest median absolute relative deviation from a case's R median, 1.25% here. This rule provides no confidence interval.
- The sample is small. Cache sharing, model variance, execution order and simple contracts limit conclusions. Passing these assertions does not establish quality for complex features, visual work, operations or security.

The two complete benchmarks cost $1.6762154 and $1.5622156 in API equivalents. A separate red-to-green run passed in four requests, $0.0866608 and two green checks. Exploratory and incomplete trials are excluded from comparisons.

## Test a different environment

```sh
# This consumes Claude quota. Choose a new output file.
claude-relais bench --real --model claude-opus-5-5 --budget 4.5 --runs 3 --output my-benchmark.json
claude-relais report my-benchmark.json
```

Restrict the sample with `--only singular`, `--only limits`, `--only routing` or `--arms RX`. The runner stops launching trials near the limit and caps individual calls. Claude can report costs after a response. Leave headroom. Result files contain per-trial metrics without prompts or code.

`node scripts/probe-claude.mjs` exercises the installed CLI with synthetic settings, a dummy key and a loopback provider. It checks allowed tools, worktree edits, protected tests, resume, conversational dispatch, one-request patches and large-diff review. In the archived setup, a deterministic Bash output fell from 18,340 to 2,330 serialized bytes on two devices. Instructions and schemas were roughly 68,300 bytes in chat, 65,900 in `--direct` and 5,100 for a patch. **Serialized bytes only measure content size.** A shorter output can trigger an extra read. Keep useful lines and the evidence file.

For a real evaluation, keep a control group, assess quality blind and compare similar scope, risk and checks. Track repeated edits, resume costs, tool fallback, human review effort and elapsed time. Reject any quality regression, a slowdown over 25% or a degradation in direct work over 5%. At 5–15% savings, decide based on actual human time saved.
