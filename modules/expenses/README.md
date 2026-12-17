# Expenses (`expenses`)

Shared household expense splitting. Add an expense (description, amount, who paid, who takes part, split equally or by integer shares, date, optional category). The module keeps a balance per person, suggests the fewest payments to settle up (largest debtor pays largest creditor) and records settlements, which count in the balances. Monthly totals per category for this and last month.

- Amounts are integer cents; the remainder of a split goes to the first participants (largest remainder), so parts always add up exactly.
- The creator of an expense or an admin may edit or delete it.
- Tile: your balance ("You are owed", "You owe", "All square") and the last expense. Detail: balances, settle-up with a Record button, add/edit form, filterable list.
- Admin config: `currency` (ISO code, default EUR, one currency for the household).
