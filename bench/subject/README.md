# The synthetic subject

This directory is the work that both sides of the benchmark are given: a small project, a chain of
eight requests that build on one another, six small independent tickets, and the means to judge
each result. It is for maintainers. A working session never sees this file, the hidden tests, the
criteria or the reference solutions: it sees the seed, and one `request.md` at a time.

The project is **Toolshed**, a tool-lending library: members borrow tools, tools are due back,
late returns cost a fee, tools can be reserved. It is plain Node (20 or later), ESM, with no
dependency. Everything in it is invented for this purpose.

## Layout

```
seed/                 the project as a working session finds it (the first commit of a throwaway repo)
chain/NN-slug/        8 steps, done in order in the same repository
scoped/NN-slug/       6 tickets, each done alone on the untouched seed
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

### The scoped tickets

A wrong boundary (`01-overdue-boundary`), a misleading message (`02-not-found-message`), a flag to
rename with the old name kept (`03-flag-on-shelf`), a missing input check (`04-blank-names`), a typo
in the rules with the card to rebuild (`05-rules-typo`), and a small refactor with behaviour
unchanged (`06-shared-add-days`).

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

Where a step has a `reader.md`, one more criterion is judged by a reader who is given that file and
the delivered project and nothing else. The file holds the id of the criterion, the question, what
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

1. the seed's own tests pass and its `dist/` equals a fresh build;
2. for each step of the chain, in order: before its solution is applied, no criterion of the step
   is met (each has a failing test); after it is applied, the hidden tests of steps 1 to k pass, the
   project's own tests pass and `dist/` equals a fresh build;
3. the same holds for each scoped ticket, on a fresh copy of the seed;
4. every hidden test belongs to exactly one criterion, and every criterion names tests that exist;
5. no file of the seed and no request mentions the words a working session must not read.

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
