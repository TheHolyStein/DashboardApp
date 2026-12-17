# Water (`modules/water`)

Per-user hydration tracker with owner-zone days, streak and reminders. Module id `water`, version 0.1.0, scope `user`, `multiInstance: false`, no instance settings (prefs are server-side per user).

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile sizes, `tick` job; types `Prefs`, `Reminders`, `Snapshot`, `Overview`, `DayTotal`, `EntryView`; `DEFAULT_PREFS` |
| `server/index.ts` | migration 1, `setup`, `tick` job (reminders + pushAll), `onInstanceChange`, routes; `parsePrefs` |
| `server/dates.ts` | `localDate`, `localMinutes`, `addDays`, `lastDates` (zone via Intl, UTC fallback) |
| `server/streak.ts` | `streak(totals, goal, today)` pure |
| `server/pace.ts` | `expectedMl`, `isAwake`, `isBehind`, `slotOf`, `GLASS_ML` pure |
| `client/{index.ts,Tile.svelte,Detail.svelte,Ring.svelte,model.ts}` | tile (ring + quick-add), detail (chart, history, settings), ring, `newer/toSnapshot/fraction/parseSizes/formatMl` |
| `fixtures/tile.json` | snapshot fixture |
| `tests/{server,client,routes,pace}.test.ts` | contract suites, routes, pure logic |

## Interfaces

Routes (`/api/m/water/`): `GET /overview` view -> `Overview`; `POST /entries {ml int 1..3000}` edit -> `Overview`; `DELETE /entries/last` edit -> `Overview` (idempotent, only caller's today); `PUT /prefs {goalMl 250..10000, sizes 1..5 x 10..2000, reminders{enabled,wakeHour 0..23,sleepHour 1..24 (> wake),everyMin 15..720}}` edit -> `Overview`.
DB: `m_water_entries(id, user_id, day, at, ml)` idx `(user_id, day)`; `m_water_prefs(user_id PK, prefs_json, last_reminded_at)`. Store key `rev`.
Job `tick` (300 s, module): `remind` then `pushAll`. Notification keys `m.water.notify.title|body`, `userIds:[user]`, dedupe `water:<user>:<day>:<slot>`.
Snapshot (public, reaches every viewer of a shared page): `{epoch, rev, date}` only. `Overview` = Snapshot + `goalMl, totalMl, sizes, streak, canUndo, days[7], prefs, history[30], entries` (today); returned only to the caller.

## Flow

Write -> DB -> `afterWrite` (bump rev synchronously, build caller overview, persist rev, `pushAll`) -> Tile/Detail apply the answer via `newer`. Owner clients refetch `GET /overview` when the pushed `{epoch, rev, date}` is newer than the held overview (`isCurrent`), so other devices and midnight update; non-owners show a neutral state and make no request. Writes use `serial`.

## Invariants / gotchas

- Every query filters by `user_id = req.user.id`; snapshots hold only epoch/rev/date (test: no amounts in `host.pushed`).
- `day` is stored as the local date at entry time; the streak compares past days to the current goal.
- Entries and undo order by `at, rowid` (equal timestamps possible).
- Behind = expected linear pace minus total strictly greater than one glass (250 ml). Reminders off by default; `last_reminded_at` enforces the N-minute gap, reset on prefs save.
- Time only via `host.now()`; client chart values are true values (no scaling in labels).

## Tests

`pnpm --filter @dash/module-water test`. `routes.test.ts`: two users (Berlin/UTC), instances i1/i2, `host.setNow/advance`, calls `server.jobs.tick` directly.

## Extend here

New pref: extend `PrefsBody` + `Prefs` + `DEFAULT_PREFS` (old stored JSON then falls back to defaults via `parsePrefs`, so make additions optional with defaults), Detail form, test. New metric: add to `overviewOf`, decide if it belongs in `Snapshot`, update fixture.
