The card at dist/rules-card.html still opens with that little "at a glance" list that only shows the flat numbers of the config. Replace it with a proper table, so that the numbers on the card cannot drift from config/rules.json.

The table has `id="limits"` and one body row per category, in alphabetical order, each row marked `data-category="<name>"`. Five cells per row, in this order: the category name, the loan days, the tools at a time, the late fee per day, the fee cap. The four number cells hold nothing but the value, and amounts are written like 0.25 and 30.00: for hand tools that gives `21`, `5`, `0.25`, `5.00`.

Under the table, a list with `id="general"` with one item each for: the tools at a time overall, the new-member limit together with its number of days, the grace days, the fee rounding (written like 0.10), the hold days, the renewals per loan.

Everything in those two blocks comes from config/rules.json at build time: if I change a number in the config, or add a category, and run `npm run build`, the card follows. Nothing typed by hand. The rest of the card, the rules text from docs/rules.md, stays as it is.

The build must stay reproducible (same inputs, same bytes), and the committed dist/rules-card.html must be exactly what a fresh build gives.
