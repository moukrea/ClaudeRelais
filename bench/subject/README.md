# The synthetic subject

Both sides receive the same synthetic projects and one request at a time. Toolshed manages
loans, returns, fees and reservations. Depot counts stock movements. Both use Node with ESM and
have no external dependencies. Hidden tests, criteria and reference solutions stay with the judge.

## Layout

```
seed/                 Toolshed at the first commit
depot/                Depot at the first commit
stock/NN-slug/        3 cumulative stock requests
chain/NN-slug/        8 steps, done in order in the same repository
scoped/NN-slug/       6 tickets, each done alone on the untouched seed
everyday/NN-slug/     9 steps of a conversation in short messages
orchestration/NN-slug/ 2 steps: several pieces of work at once, then a follow-up
backlog/NN-slug/      2 steps: a whole release in one message, then a follow-up
heavy/NN-slug/        3 steps: a long reading, then twice four features at once
merges.json           where the work of two steps meets in the cases that combine them
verify.mjs            proves that all of the above holds together
reporter.mjs          prints the outcome of a hidden test file as one JSON line per test
project.mjs           what verify.mjs and the judge (../lib/judge.mjs) share
```

A step and a ticket have the same files:

| File                | What it is                                                                      |
| ------------------- | ------------------------------------------------------------------------------- |
| `request.md`        | the message the person types, word for word: all a working session receives     |
| `hidden/*.test.mjs` | the tests that judge the result, written from the request                       |
| `criteria.json`     | the judged criteria: `{ "id", "tests", "sentence" }`                            |
| `reader.md`         | only where a rule cannot be settled by a test: the question and the YES rule    |
| `solution/`         | the reference solution, as an overlay of full files (plus `delete.txt`, if any) |

The steps of `everyday`, `orchestration`, `backlog` and `heavy` reuse the work of others where they can:

| File               | What it is                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `step.json`        | the messages of the step: `say` (or `request.md`), what each `expects`, and what answers it |
| `edits.json`       | the reference change of this step, as exact replacements in the project so far              |
| `hidden/reply.mjs` | what the reply to a question must say, with samples of right and wrong ones                 |

`does` in `step.json` names the steps whose change answers a message. Their hidden tests and criteria
then judge it. `{{chain/01-loan-rules}}` in a `request.md` stands for the request of that step, word
for word.

### The seed

`seed/README.md` is the project's own readme and defines its public surface: the HTTP API
(`node src/server.mjs --port 0 --data <file>`, which prints `listening on <port>`), the command
line (`node src/cli.mjs <command> --data <file>`), the data file, `docs/rules.md`,
`config/rules.json`, and `npm run build`, which writes `dist/rules-card.html`. Time is moved with
`TOOLSHED_NOW`, read at each request. The build is deterministic and `dist/` is committed, so the
committed card can be compared byte for byte with a fresh build. (`.gitignore` here re-includes
`dist/`, which the repository ignores elsewhere.)

Six small defects are planted in the seed, one per scoped ticket. The chain does not depend on
them either way: its requests do not ask for them to be fixed and its tests do not touch them.

### The chain

| Step              | What is asked                                                              |
| ----------------- | -------------------------------------------------------------------------- |
| `01-loan-rules`   | loan periods and limits per category, no due date on a Sunday, new members |
| `02-late-fees`    | late fees: per day, grace, cap, rounding; payments; what a member owes     |
| `03-reservations` | a queue per tool, and a hold that runs out and passes on                   |
| `04-renewals`     | renewals, refused for five reasons that involve reservations and fees      |
| `05-rules-card`   | an "at a glance" table on the card, generated from the config              |
| `06-suspensions`  | suspensions for debt and for late returns, which take reservations away    |
| `07-statement`    | a statement per member, which must agree with everything before it         |
| `08-loan-terms`   | version 2 of the data file: loans keep their terms; a `migrate` command    |

Steps 1, 2, 3, 4, 6 and 8 must keep `docs/rules.md` true, and with it the committed card. Step 6
has the reader check. Each reference solution is applied on top of the previous ones.

### Stock movements

The starting command is `node src/stock.mjs journal.json`. It counts signed movements in each
bin, validates balances in posting order and outputs a sorted JSON array. The contract is in
[stock.md](depot/stock.md). Depot commits a generated example journal report in `dist/`.

| Step           | What is asked                                                                            |
| -------------- | ---------------------------------------------------------------------------------------- |
| `01-transfers` | Move a quantity between bins, reject shortages and overflow, preserve existing movements |
| `02-cutoff`    | Count only the first N movements with `--through N`, including zero                      |
| `03-audit`     | Show receipts, issues, transfers and balances per SKU with `--audit`                     |

The `project` case includes the command, contract and tests in Toolshed from the start. The
`multi` case starts Depot separately. Both use the same stock requests and eight criteria.
[The case definitions](../lib/cases.mjs) set the order and identify which repository to judge.

### The scoped tickets

A wrong boundary (`01-overdue-boundary`), a misleading message (`02-not-found-message`), a flag to
rename with the old name kept (`03-flag-on-shelf`), a missing input check (`04-blank-names`), a typo
in the rules with the card to rebuild (`05-rules-typo`), and a small refactor with behaviour
unchanged (`06-shared-add-days`).

### The conversation of every day

| Step                  | Messages                                                   |
| --------------------- | ---------------------------------------------------------- |
| `01-loan-length`      | a question that must change nothing                        |
| `02-rules-and-names`  | the typo and its card, then "yes, and" another change      |
| `03-wrong-count`      | a bug report that says neither where nor why               |
| `04-missing-loan`     | "Is that normal?", then "yes, go ahead"                    |
| `05-names-in-loans`   | "Thanks! Now" a change in the list of loans                |
| `06-several-and-push` | three unrelated changes in one message, to commit and push |
| `07-change-of-mind`   | a new command, then "No, put it in the report instead"     |
| `08-categories-fr`    | an error message to improve, asked for in French           |
| `09-where`            | a question about the code just delivered                   |

### Several pieces of work at once

`01-side-by-side` asks for the first loan step, the first stock step and two scoped tickets in one
message, in parallel and in the background, then for the whole to be put together and checked.
`02-follow-up` is the second stock step. The pieces touch few lines in common.

## How a result is judged

Run each hidden test file of the step from the root of the delivered project:

```
node --test-reporter=file:///…/bench/subject/reporter.mjs --test-reporter-destination=stdout \
  /…/bench/subject/chain/02-late-fees/hidden/late-fees.test.mjs
```

Each line of the output is `{ "name", "ok", "error" }` for one test. A criterion of
`criteria.json` is met when every test it names passes; when it is not, its `sentence` is the
correction to send: it says what fails and what is expected, in the terms of the request.

The chain is cumulative: after step k, the hidden tests of steps 1 to k must all pass. A later step
never takes back what an earlier request asked for.

Where a step has a `reader.md`, a reader gets its question and YES rule together with the
anonymous delivered project. The judge keeps the correction private. The file holds the id of the criterion, the question, what
to read, the rule for answering YES point by point with the file and line to cite, and the
correction to send on a NO. A doubt is a NO only if the reader can show the case.

### How the hidden tests are written

- From the request: every assertion is something the request, or the seed's readme, says in so many
  words. Where the request leaves a choice open, the tests accept any reasonable one.
- What a document says is looked for section by section, without its layout: a number counts in
  digits or spelled out, in a sentence or in a table. Only a sentence that a request dictates is
  compared word for word.
- Through the public surface only: the API as a child process on a temporary data file, the command
  line, the data file, the rules document, the config, the card. Nothing is imported from `src/`,
  except in `scoped/06-shared-add-days`, whose request names the export.
- Each file is self-contained and opens with the same block of helpers.
- Starting a process is the slow part, so the tests of a file share a few "stories": a story plays a
  timeline once on its own data file (the server is restarted for each date) and records every
  answer without judging it; each test then checks the answers it is about. A story that cannot
  even be set up fails the tests that depend on it, not the others.
- Some tests of a criterion pass before the work is done: they guard what must not break. Every
  criterion has at least one test that fails before.

## Verifying the subject

```
node bench/subject/verify.mjs
```

builds everything in a fresh temporary directory, prints one line per check and exits non-zero if
any check fails. It runs nothing but `node` and the `test` and `build` scripts of the temporary
projects: no model, no network. It checks that:

1. both projects pass their own tests and each committed `dist/` equals a fresh build
2. for each step of the loan and stock sequences, in order, before its solution is applied, no criterion of the step
   is met (each has a failing test); after it is applied, the hidden tests of steps 1 to k pass, the
   project's own tests pass and `dist/` equals a fresh build;
3. the same holds for each scoped ticket, on a fresh copy of the seed;
4. every hidden test belongs to exactly one criterion, and every criterion names tests that exist;
5. the combined project passes the checks for both subjects after all eleven changes
6. in `everyday`, `orchestration`, `backlog`, `heavy` and `long`, message after message in one project,
   every criterion is missing before its step and met after it, the earlier requests still hold, and the project's own
   tests pass. For `long` the earlier ones are checked at the end: the driver checks them at each step;
7. a right reply to each question is accepted and a wrong one refused;
8. the seeds and requests keep the hidden material out of the conversation.

| Option              | Effect                                                                  |
| ------------------- | ----------------------------------------------------------------------- |
| `--step chain/03-…` | only the checks of that step or ticket (may be repeated)                |
| `--json`            | a machine-readable result: `{ "ok", "checks", "failed", "durationMs" }` |
| `--jobs <n>`        | how many checks run at the same time (default: one per core, 8 at most) |
| `--keep`            | leave the temporary projects on disk                                    |
| `--refresh-dist`    | first rewrite every committed card from a fresh build, then verify      |

## Changing the subject

- A solution is an overlay: it holds, in full, each file that the step adds or changes. Changing a
  file in one solution may require the same change in the later solutions that carry that file.
- After any change to a rules document or to what the card is built from, including a reformatting
  of `docs/rules.md`, run `node bench/subject/verify.mjs --refresh-dist`: it rebuilds the card of the
  seed and of every solution, in order.
- When a request changes, change the hidden tests and the criteria from the request, then the
  solution. When a hidden test fails against the reference solution, ask first whether the request
  says what the test demands.
- The helper block that opens the hidden test files is the same everywhere: change it everywhere.

## Testing the terminal driver

With the CLI built and tmux installed, `node --test bench/subject/driver.mjs` runs every case on both sides. The pull request checks cover `chain`, `scoped`, `everyday` and `orchestration`. Starting the Bench workflow manually also covers `project`, `multi`, `long`, `backlog` and `heavy`, or only the cases that match its `cases` input.

The test gives the runner a private home, configuration and terminal. A local fixture receives the exact requests, applies reference solutions and writes synthetic counters. On the Relais side it calls the prompt hook and the real conversation tools to create a ticket and respond to the local delivery, and the Stop hook to finish its worktree. The independent reader has a fixed answer. In `chain` its cost takes each side over the threshold after step six. The test verifies that the seventh request waits for the next run and the closing totals count the first six steps exactly once.

In the cases of real use the fixture replies to the questions, and calls the conversation tools with the messages as they are typed. When Relais refuses to start on one of them, the fixture says so and the runner has to insist, as in a real pass. The test prints the messages each step took. It also checks the push of `everyday`, and one compaction and two short absences in `long`.

These runs check the terminal, the judge and the arithmetic. They cannot establish model quality, actual savings or how the live client renders a dialog.

## Replaying the long cases

The Bench workflow also runs `node --test bench/subject/replay.mjs` against the CLI built from the same commit. The script uses `target/debug/claude-relais` by default. Set `RELAIS_TEST_CLI` to an absolute path to select another build.

For each of `project` and `multi`, the test applies the reference changes to a plain checkout and to a Relais ticket worktree. It stops after five steps, reloads the saved record and continues through all eleven. On each delivery it compares every file byte for byte before running the cumulative judge, then checks the exact commit on the integration branch. This checks the protocol with a simulated conversation and a fixed reader verdict. A last test finishes two tickets side by side from the same commit and checks that both are integrated, the second after a refresh. No session is billed and the test supplies no model quality or cost result.
