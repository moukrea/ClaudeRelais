# Bin counts

Run `node src/stock.mjs journal.json`. The journal is a JSON array, in posting order. Each movement has a nonempty string `sku`, a nonempty string `bin` and a nonzero signed safe integer `delta`. A positive quantity is a receipt, a negative quantity is an issue. Names are case sensitive and may include punctuation. The journal must never be edited by a report.

Start every bin at zero. After every movement the affected balance must be a nonnegative safe integer. Reject the first bad movement with exit status 1, empty stdout and `Invalid movement N` on stderr, where N starts at 1. Reject missing or unknown command arguments with status 2 and `Invalid options` on stderr.

On success write one JSON array to stdout, exit with status 0 and keep stderr empty. Each nonempty bin gets one row `{"sku":"bolt","bin":"A","quantity":3}`. Omit zeros. Sort by sku and then bin using Unicode code unit order as in JavaScript string comparison. No input movements gives an empty array.
