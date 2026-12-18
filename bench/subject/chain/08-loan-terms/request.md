Last one, and it touches the data. Today a loan follows config/rules.json as it is at the moment: when I change a loan period or a fee, the loans that are already out change with it. That is wrong: a loan must keep the terms it was made under.

So, version 2 of the data file: `"version": 2`, and every loan carries `"terms": { "loanDays", "lateFeeCents", "feeCapCents" }`, copied from its tool's category in config/rules.json on the day of borrowing. The fee of a loan, running or charged, uses the loan's own `lateFeeCents` and `feeCapCents`; a renewal starts a new period of the loan's own `loanDays`. A change in the config then only concerns the loans made after it. The grace days, the rounding and every other number stay read from the config, as today.

The service must keep loading version 1 files. A loan from a version 1 file has no terms: it gets the numbers the config has at the moment the file becomes version 2. Whenever the service writes the data file, it writes version 2. A file with a version higher than 2 is refused with `unsupported_version`, as today.

Add `node src/cli.mjs migrate --data <file>`:

- on a version 1 file it saves an exact copy of the file as `<file>.v1.bak`, rewrites the file as version 2 and prints `migrated <file> to version 2`;
- on a version 2 file it changes nothing, writes no backup and prints `already at version 2`;
- the exit code is 0 in both cases.

Migrating must not change what anybody sees: the statement of a member is the same before and after.

Add this sentence to docs/rules.md, word for word: "A loan keeps the loan period, daily fee and cap in force on the day it was borrowed; later changes apply to new loans only." Rebuild the card. And the section of the README on the data file must describe version 2.
