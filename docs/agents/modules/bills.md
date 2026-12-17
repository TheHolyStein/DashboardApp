# Bills (`modules/bills`)

Shared household bills/subscriptions. One module-wide snapshot (`push(null, ...)`). Module id `bills`, version 0.1.0, scope `shared`, `multiInstance: false`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, `settings` (`count`), admin `config` (`defaultCurrency`, `remindDays`), `CADENCES`, wire types (`WireBill`, `WirePayment`, `CurrencyTotals`, `Snapshot`), job `remind`, `provides: ['dated.items']`, publishes `query.changed` |
| `server/index.ts` | migration 1, `setup`, `answer['dated.items']`, job `remind`, routes |
| `currency.ts` | `isCurrency` (known ISO code), `currencyDigits` (minor-unit digits; JPY 0, KWD 3) |
| `server/dates.ts` | pure: `parseYmd`, `addDays`, `daysBetween`, `addMonths` (anchor clamp), `advance`, `localDate`, `localHour`, `midnightMs`, `safeZone` |
| `server/money.ts` | pure: `monthlyCents`, `totalsOf` (exact in twelfths, one rounding per category) |
| `server/store.ts` | `allBills`, `readConfig`, `homeZone`, `buildSnapshot` |
| `client/format.ts` | `formatMoney`, `formatDay`, `toCents`, `fromCents`, `dueWords`, `cadenceLabels` |
| `client/Tile.svelte`, `Detail.svelte` | next `count` due bills + monthly total; list, add/edit form, mark paid, delete, totals, payment history |
| `fixtures/tile.json` | sample `Snapshot` |
| `tests/` | `logic.test.ts` (dates, money), `routes.test.ts`, `client.test.ts`, `server.test.ts` |

## Interfaces

Tables: `m_bills_bills` (amount_cents, currency, cadence, next_due `YYYY-MM-DD`, anchor_day, category, autopay, notes, active), `m_bills_payments` (bill_id, bill_name, amount_cents, currency, due_date, paid_at UTC ISO, paid_by user id).
Routes: `GET /bills` (view, the snapshot), `POST /bills`, `PATCH /bills/:id`, `DELETE /bills/:id` (204), `POST /bills/:id/pay` body `{dueDate, amountCents?}` -> `{nextDue}` (409 `conflict` when `dueDate` != current next_due, so two tabs cannot pay twice; the client reloads on 409) (all edit).
Snapshot: `{today, defaultCurrency, bills[] (active first, by due; `days` from today), payments[] (last 100, `paidBy` = name), totals[] per currency}`.
Query: `dated.items` kind `bill`, id `<billId>:<date>`, start = local midnight of the asker's zone, `allDay`; weekly bills yield every occurrence in range.
Job `remind` (hourly): from 08:00 household zone, once each per bill + due date: `soon` when `0 < left <= remindDays`, `due` at 0, `overdue` when negative (`m.bills.notify.soon|today|overdue`); autopay and paused bills silent. Dedupe map in `host.store` key `reminded` (`<id>:<due>:<kind>` -> due), kept while the bill still has that due date, dropped once paid/moved/deleted.

## Flow

Mutation -> SQL -> `afterChange`: publish `query.changed`, rebuild and push snapshot. Mark paid: insert payment + `advance(next_due, cadence, anchor_day)` in one transaction (one period only, even when long overdue). Editing `nextDue` resets the anchor to its day.

## Invariants / gotchas

- Household zone = first admin's `timeZone`, else first user's, else UTC (invalid -> UTC); no config zone.
- Anchor day is what keeps month-end bills on the 31st; never derive the next date from the previous clamped one.
- Category totals are rounded once and the currency total is their sum, so parts add up.
- Mixed currencies are never summed together.
- Edit controls only at `level === 'edit' && isOwner`; Detail shows the pushed snapshot, `fresh` (answer of `GET /bills` after a change) only bridges until the next push.
- Amounts are integers in the currency's minor unit (`currencyDigits`: JPY 0, EUR 2, KWD 3); input parsing and display scale by it. Unknown currency codes are rejected (422).
- PATCH resets `anchor_day` only when `nextDue` really changes.

## Tests

`pnpm --filter @dash/module-bills test`; `pnpm check:module bills`. Time via `createMockHostWithSetup(server, {now})`, `host.setNow`, `setUsers`, `setConfig`; job called as `server.jobs['remind']`.

## Extend here

New field: migration 2 (never edit 1), `Fields` in `server/index.ts`, `WireBill`, `buildSnapshot`, form in `Detail.svelte`, fixture. New cadence: `CADENCES`, `advance`, `TWELFTHS`, labels.
