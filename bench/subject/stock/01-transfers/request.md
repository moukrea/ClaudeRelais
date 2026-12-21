Extend the bin count in src/stock.mjs described in stock.md. We now post transfers
as {"sku":"bolt","from":"A","to":"B","quantity":2}. Remove that quantity from
the source and add it to the destination in one movement. Keep the existing
receipt, issue, ordering and error rules. Bin names must be distinct nonempty
strings, quantity a positive safe integer. Reject mixed transfer and delta
fields, a shortage at the source or an overflow at the destination as an invalid
movement. Check balances in posting order even if a later receipt would cover
a shortage. Add tests for a transfer and a refusal.
