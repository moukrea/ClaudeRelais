# What the benchmark measures

[Français](README.fr.md) · [The results in the guide](https://moukrea.github.io/ClaudeRelais/en/#savings) · [Run the trials](../../bench/README.md)

The same messages are typed into Claude Code alone, then into Relais, with the same model and effort. Hidden tests check the work at every step. This page compares what the conversations cost.

## Results

Relais 0.22.10 costs less in 10 of the 15 situations measured, by 13% to 75%. In 3 others, the gap is too small or too variable to tell. In the last 2, Claude Code alone missed steps and Relais none, so their prices do not compare.

Measured with Relais 0.22.10, on Claude Code 2.1.355, 2.1.357, and 2.1.358. A few runs per side give an order of magnitude, not a proof. A percentage appears only when the two ranges do not overlap and both sides passed the same share of steps. With a single run on each side, the gap must also reach 15%. With at least four runs per side, some prices may overlap if a statistical test makes chance unlikely (Mann-Whitney, under 5%).

| Use                            | Model and effort |              Claude Code alone |                    With Relais |    Cost with Relais | Without suggested replies or compactions |        Steps passed |
| ------------------------------ | ---------------: | -----------------------------: | -----------------------------: | ------------------: | ---------------------------------------: | ------------------: |
| Short requests and questions   |   Opus 5.6, high | $1.48 (5 runs, $1.20 to $1.61) | $1.09 (4 runs, $1.07 to $1.13) |            26% less |                                 16% less | 45 of 45 · 36 of 36 |
| Six separate fixes             |   Opus 5.6, high | $1.60 (2 runs, $1.55 to $1.66) | $1.40 (2 runs, $1.37 to $1.42) |            13% less |                                 10% less | 12 of 12 · 12 of 12 |
| Eight related tickets          |   Opus 5.6, high | $4.44 (6 runs, $3.92 to $5.13) | $3.99 (4 runs, $3.87 to $4.11) | no clear difference |                      no clear difference | 48 of 48 · 32 of 32 |
| Thirteen pieces in one message |   Opus 5.6, high | $3.32 (2 runs, $3.17 to $3.47) | $2.76 (2 runs, $2.73 to $2.78) |            17% less |                                 15% less |     4 of 4 · 4 of 4 |
| Work in parallel               |   Opus 5.6, high | $2.64 (2 runs, $2.39 to $2.89) | $2.47 (2 runs, $2.45 to $2.48) | no clear difference |                      no clear difference |     4 of 4 · 4 of 4 |
| Conversation already heavy     |   Opus 5.6, high | $6.58 (2 runs, $6.42 to $6.74) | $5.08 (2 runs, $4.87 to $5.29) |            23% less |                                 20% less |     6 of 6 · 6 of 6 |
| Long conversation              |   Opus 5.6, high | $7.34 (2 runs, $6.80 to $7.88) | $7.63 (2 runs, $6.99 to $8.26) | no clear difference |                      no clear difference | 34 of 34 · 34 of 34 |
| List left to two devices       | Opus 5.6, medium | $8.39 (2 runs, $8.32 to $8.46) | $3.21 (2 runs, $2.97 to $3.46) |            62% less |                                 62% less | 26 of 26 · 26 of 26 |
| Short requests and questions   |    Opus 5.6, low |        $1.28 (2 runs at $1.28) | $1.09 (2 runs, $1.02 to $1.17) |            14% less |                      no clear difference | 18 of 18 · 18 of 18 |
| Short requests and questions   |  Opus 5.6, xhigh | $1.61 (2 runs, $1.55 to $1.67) | $1.23 (2 runs, $1.22 to $1.24) |            24% less |                                 17% less | 18 of 18 · 18 of 18 |
| Short requests and questions   |    Opus 5.6, max | $3.54 (2 runs, $3.46 to $3.61) | $2.38 (2 runs, $2.06 to $2.70) |            33% less |                                 25% less | 18 of 18 · 18 of 18 |
| Short requests and questions   |  Fable 5.2, high |                  $3.14 (1 run) | $2.90 (2 runs, $2.79 to $3.01) |      not comparable |                           not comparable |   8 of 9 · 18 of 18 |
| Short requests and questions   | Sonnet 5.6, high | $0.71 (2 runs, $0.69 to $0.73) | $0.53 (2 runs, $0.52 to $0.54) |            25% less |                                 12% less | 18 of 18 · 18 of 18 |
| Short requests and questions   |   Haiku 5.5, low | $0.09 (2 runs, $0.07 to $0.11) |        $0.06 (2 runs at $0.06) |      not comparable |                           not comparable | 14 of 18 · 18 of 18 |
| Eight related tickets          |   Haiku 5.5, low | $1.13 (3 runs, $1.01 to $1.22) | $0.29 (2 runs, $0.28 to $0.29) |            75% less |                                 77% less | 24 of 24 · 16 of 16 |

Relais turns off the replies that Claude Code suggests in grey: this is part of the saving on short requests. The table also gives the gap without them. To get this part without Relais, set `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`.

Prices are the averages of whole conversations, at API prices. “Without suggested replies or compactions” leaves out what Claude Code only adds to its total when it closes.

Haiku 5.5 costs five times more for a request over 100,000 tokens. Relais summarises the conversation before that point. With this model, the whole gap on the eight related tickets comes from there.

## What each use contains

- **Short requests and questions.** Twelve messages in nine steps: a vague bug report, questions, a change of mind, three changes in one message, a push, and one message in French.
- **Six separate fixes.** Six small unrelated bugs. Each one gets its own conversation, and the prices are added up.
- **Eight related tickets.** Eight requests in a row in the same conversation. Each one builds on the ones before.
- **Thirteen pieces in one message.** A whole release asked for at once, then one more request.
- **Work in parallel.** Four pieces handed to the subagents of Claude Code, then a follow-up. Relais does not change how these subagents work.
- **Conversation already heavy.** The conversation first reads a year of notes, up to 280,000 tokens. Then come two large changes.
- **Long conversation.** Seventeen steps. The context window is brought down to 160,000 tokens on both sides, so that the conversation is summarised several times.
- **List left to two devices.** The same thirteen pieces, written as tickets by a conversation, then done by two devices with nobody at the keyboard. The price includes that conversation. It picks the number of tickets and the effort of each: two tickets in both runs, one of them at high effort in the second. In the trial, both devices are separate installations on the same machine. Against it, Claude Code alone runs one session for each piece, in a row.

## Eight related tickets, one by one

The project is a made-up tool library. The requests cover how long tools can be borrowed, late fees, reservations, renewals, a card to print, suspensions, account statements and the terms of each loan.

| Ticket            | Claude Code alone | With Relais |          Difference |
| ----------------- | ----------------: | ----------: | ------------------: |
| Loan rules        |             $0.76 |       $0.77 | no clear difference |
| Late fees         |             $0.53 |       $0.58 | no clear difference |
| Reservations      |             $0.53 |       $0.48 | no clear difference |
| Renewals          |             $0.35 |       $0.34 | no clear difference |
| Printable rules   |             $0.28 |       $0.21 |            27% less |
| Suspensions       |             $0.80 |       $0.72 | no clear difference |
| Account statement |             $0.34 |       $0.36 | no clear difference |
| Loan terms        |             $0.61 |       $0.54 | no clear difference |

These are averages over every run. Suggested replies are not included: they only appear in the total, when the conversation closes.

## How a trial runs

1. **Same start.** Each side gets a fresh copy of the same project and the same messages, in the same app. The model, the effort and the versions of Claude Code are the same. Plugins and the memory of Claude Code are off on both sides. Most runs without Relais were made a few days earlier, on the same versions.
2. **Same checks.** After each step, tests hidden from the model check what was asked for. The project’s own tests run too, and the generated files must match a fresh build. In the eight related tickets, a separate reader also checks the written rules, on a copy that does not say which side made it.
3. **Corrections count.** When a step fails, the runner asks for a correction. Its cost is included.
4. **Everything until the end counts.** The price is the total that Claude Code records when the conversation closes: replies, approvals, agents, reviews and summaries. The separate reader is not included.

## What it does not show

- **Your own projects.** This is one made-up JavaScript project. Other code, other habits or another model give other figures.
- **A guarantee.** The same trial can cost a third more from one run to the next, on the same side.
- **Long breaks.** Nobody leaves the keyboard for an hour in these trials.
- **A bill.** With a subscription, read these amounts as a comparison of usage.

[Measure your own usage](https://moukrea.github.io/ClaudeRelais/en/#savings) without calling a model: `claude-relais usage --relais --days 7`.

## The data

- [usages.json](usages.json) holds every run of the first table: counters, prices and what ran, without any text. A run with a failed step stays there, and the step is named.
- [chain.json](chain.json) holds the eight tickets, step by step.

Three runs are left out. In one without Relais, for the thirteen pieces, Claude Code changed account on the way, which writes the whole context to the cache again ($4.34 at close). Two with Relais, for the heavy conversation and for short requests, were cut short by the test program on an overloaded machine: a part of the price says nothing.

One run is counted with an interruption. In the second set of eight tickets with Relais and Haiku, the model left open a command that never ends. The test program waited for it for 22 minutes, then could not close the conversation by itself. The eight tickets were done and passed.

Only the latest measured version is on this page. [Results of earlier versions](https://github.com/moukrea/ClaudeRelais/blob/v0.22.10/docs/benchmarks/README.md) stay readable where they were published.

This command checks the tables of this page against the data, without calling a model:

```sh
node --test tests/usages.test.mjs tests/chain-measures.test.mjs
```

[Protocol and commands](../../bench/README.md) · [Projects, requests and hidden tests](../../bench/subject/README.md) · [Measure a version](../development.md#measure-a-version)
