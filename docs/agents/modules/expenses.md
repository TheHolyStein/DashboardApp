# Expenses (`modules/expenses`)

Shared household expense splitting with balances, greedy settle-up and recorded settlements. Module id `expenses`, version 0.1.0, scope `shared`, `multiInstance: false`, levels `view|edit`. No jobs, no bus, no network. Package `@dash/module-expenses`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | `config` (`currency`, `^[A-Z]{3}$`, default EUR), `Snapshot`, `BalanceRow` types |
| `server/split.ts` | Pure: `splitAmount` (largest remainder, ties by participant order), `balancesOf`, `settleUp` |
| `server/data.ts` | SQLite access, `Expense`/`Settlement`, `monthTotals`, `previousMonth`, `partsOf` |
| `server/index.ts` | migration 1, routes, `pushSnapshot`, `isDate`, `dayOf` |
| `client/money.ts` | `parseCents` (text to integer cents), `centsText`, `formatMoney` (2 decimals) |
| `client/Tile.svelte`, `client/Detail.svelte` | tile (viewer balance via `GET /me`, last expense), detail (balances, settle up, form, list, month totals) |
| `fixtures/tile.json` | `Snapshot` fixture |
| `tests/` | `split` (pure), `routes` (mock router), `client`, `server` (contract suite) |

## Interfaces

| Method path | Level | Notes |
|---|---|---|
| GET `/me` | view | `{userId, isAdmin}` (tile picks the viewer's balance) |
| GET `/overview` | view | `{currency, me, users, balances, transfers, totals{current,previous}, categories, settlements(20)}`; months by the caller's zone |
| GET `/expenses` | view | query `q, user, payer, category, month(YYYY-MM)`; max 200, newest first; rows carry `parts`, `canEdit` |
| POST `/expenses` | edit | `{description, amount(int cents), payer?, participants[], split equal|shares, shares[]?, date?, category?}`; answers `{id}` |
| PUT `/expenses/:id` | edit | same body; creator or admin else 403; 204 |
| DELETE `/expenses/:id` | edit | creator or admin; 204 |
| POST `/settlements` | edit | `{from, to, amount, date?}`, from != to; answers `{id}` |
| DELETE `/settlements/:id` | edit | creator or admin; 204 |

User ids are validated against `host.users()` (422), except: PUT also accepts the ids already on that expense, and settlements accept anyone with a balance (removed users stay editable/settleable). An identical settlement (from, to, amount) within 10 s answers the existing id (double-tap guard). Payer defaults to the caller, date to the caller's local today.

Snapshot (`push(null)`): `{currency, balances[{userId,name,cents}], last{description,amount,payerName,date}|null, count}`; household-wide, identical for everyone.

DB: `m_expenses_items` (id, description, amount, payer, participants JSON, shares JSON|null, date, category, created_by, created_at), `m_expenses_settlements` (id, from_user, to_user, amount, date, created_by, created_at).

## Flow

Every write calls `pushSnapshot` (reads all rows, builds balances); Detail refetches `/overview` + `/expenses` on every pushed snapshot and filter change.

## Invariants / gotchas

- Balance = paid - own share; settlement from->to adds to `from`, subtracts from `to`; balances sum to 0.
- Participant order matters for remainder cents (stored order). Equal split = weights all 1.
- Balances list users from `host.users()` plus removed ids that still hold a non-zero balance.
- Category totals count expense amounts, not settlements; null category = "No category".
- Detail shows removed users as "Former member" and keeps them (stored order) when editing, so an unchanged save leaves balances identical; Record is disabled while in flight.
- Two-decimal currencies assumed (client forces 2 fraction digits).
- i18n `settings.expenses.currency` is the config label.

## Tests

`pnpm --filter @dash/module-expenses test`; `pnpm check:module expenses`.

## Extend here

New split mode: extend `splitAmount` weights and `ExpenseBody` in `server/index.ts`. Exports/CSV or multi-currency would need a schema change (new migration).
