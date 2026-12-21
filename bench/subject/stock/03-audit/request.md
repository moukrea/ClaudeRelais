Add --audit after the filename in the stock command. It can go before or after
--through N. In this mode emit one JSON row per sku seen in the selected movements,
as an array sorted by sku in the usual order. Give each row only sku, received,
issued, moved and onHand. Received and issued are positive totals for receipts and
issues, moved counts each transferred unit once, onHand sums balances across bins.
Use zero for absent totals and include every sku even when onHand is zero. Keep the
same validation and exit codes, reject repeated --audit as Invalid options and
leave the report without --audit unchanged. Test a transfer and an empty balance.
