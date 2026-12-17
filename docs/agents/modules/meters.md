# Meters (`modules/meters`)

Shared utility meters with readings, interpolated consumption, 12-month chart, yearly projection, monthly reminder. Module id `meters`, version 0.1.0, scope `shared`, `multiInstance: false`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile sizes, `config` (currency, reminderDay, timeZone), `METER_KINDS`, wire types (`Snapshot`, `TileMeter`, `Overview`, `WireMeter`, `WireReading`, `MonthPoint`), job `refresh` |
| `server/index.ts` | `defineServer`: migration 1, setup, `refresh` job (reminder + push), routes, overview builder |
| `server/analysis.ts` | pure `analyse`, `segmentsOf`, `consumedBetween`, `deltasOf` (interpolation, months, projection) |
| `server/decimal.ts` | exact scaled-integer parse/format, BigInt `mulDiv`, `costCents` |
| `server/zone.ts` | Intl zone helpers: `localParts`, `monthStart`, `addMonths`, `isZone` |
| `client/Tile.svelte`, `Detail.svelte`, `format.ts`, `index.ts` | tile, detail (chart, readings, forms), display helpers (`wallToIso`, `formatMilli`, `formatMoney`) |
| `fixtures/tile.json`, `detail.json` | Snapshot / Overview samples |
| `tests/` | `analysis.test.ts` (pure), `routes.test.ts` (routes, reminder), `client.test.ts`, `server.test.ts` (suite) |

## Interfaces

Units: reading values and consumption are integers in thousandths (`milli`, 3 decimals, wire strings like "1234.567"); price = integer 1/10000 currency unit per unit (`price_e4`, wire string up to 4 decimals); base fee and costs integer cents. Products use BigInt, rounded half up.

Routes (`/api/m/meters`): `GET /overview` (view) -> `Overview`; `POST /meters` {name, kind, unit, price?|null, baseFee?} (max 20); `PATCH /meters/:id`; `DELETE /meters/:id` (204, removes readings); `POST /meters/:id/readings` {value, at? ISO, replaced?}; `DELETE /meters/:id/readings/:rid` (204). All changes level `edit`.
Reading rules (422, `details.reason`): `lower` (below previous unless replaced), `higher` (above a later non-replacement reading), `future` (> now + 1 h). Deleting a replacement that would leave next < prev: 409 `replacement`.

Snapshot (shared, `push(null, ...)`): `{ currency, meters: [{id,name,kind,unit,latestAt,latestMilli,monthMilli}] }`. `monthMilli` = interpolated consumption this month + recent average extrapolated from the last reading to now.

Notifications: `m.meters.notify.title` / `.body` (vars `names`), dedupe `meters:reminder:YYYY-MM`; store key `reminded` = last month key sent.

DB: `m_meters_meters`, `m_meters_readings (meter_id, at ISO UTC, value_milli, user_id, user_name, replaced)`.

## Flow
Mutation -> write -> `pushSnapshot` (rebuilds overview, pusher dedupes). Hourly `refresh`: `remind` then `pushSnapshot` (estimates move with time). Detail loads `/overview` on mount and again whenever the pushed snapshot changes.

## Invariants / gotchas
- Household zone: config `timeZone`, else first admin's zone, else UTC; invalid zones fall back.
- Replaced reading = new baseline: segment before it is skipped (also reduces coverage, so months are `partial`). Negative deltas are clamped to 0.
- Month value null = no segment covers it. Projection needs >= 1 day covered; basis window = last 365 days before the newest reading.
- Cost = consumption*price + base fee prorated by covered time of the month (yearly projection: 12 full fees); null when no price and no fee. Price changes apply retroactively.
- Reminder only fires while some meter lacks a reading since the start of the month; sets the ledger only when it notifies.
- Limits: 20 meters, 5000 readings per meter (422 `limit`). The overview loads only readings since min(now-800 d, newest-366 d) plus one baseline reading before; deletes load all.
- Detail: edit-meter form (PATCH); reading input shows a parsed preview with delta, and an entry like "1,234" (one separator, 3 digits) that implies >20x the consumption of the other reading needs a confirm checkbox (`readingPreview` in client/format.ts).
- `who` is stored as the user's name at write time.

## Tests
`pnpm --filter @dash/module-meters test`; `pnpm check:module meters`.

## Extend here
Edit readings, price history, per-meter reminder, `dated.items` provider, CSV export.
