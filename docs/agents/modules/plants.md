# Plants (`modules/plants`)

Shared household plant care: water/fertilize schedules, who did it last, daily reminder, `dated.items`. Scope `shared`, `multiInstance: false`, version 0.1.0.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | `config` (timeZone), `WirePlant`, `Snapshot`, `HistoryEntry`, manifest (job `refresh` 900 s, publishes `query.changed`, provides `dated.items`) |
| `server/index.ts` | migration 1, `householdZone`, `buildPlants`, routes, `refresh` job (push + reminder), `dated.items` answer |
| `server/days.ts` | zone-local `dayOf`/`hourOf`, `addDays`, `diffDays`, `dueDay` (YYYY-MM-DD math through UTC midnight) |
| `client/Tile.svelte` | plants with `waterDays <= 0`, one-tap Watered (`data-edit`), else "all happy" |
| `client/Detail.svelte` | list, status, history, add/edit/delete, undo |
| `client/status.ts` | `statusOf(days)` overdue/today/later |
| `fixtures/tile.json` | `Snapshot` fixture |
| `tests/` | `routes.test.ts` (logic, routes, reminder, dated.items), `client.test.ts`, `server.test.ts` |

## Interfaces

Config: `timeZone` (default `''`; blank or invalid = first admin user's zone, else UTC). No settings.
DB: `m_plants_plants` (id, name, location, water_every, fert_every (0 = never), notes, created_at); `m_plants_events` (id, plant_id, kind water|fertilize, at ISO, user_id, user_name), index (plant_id, at).

| Route | Level | Notes |
|---|---|---|
| GET `/plants` | view | `Snapshot` |
| GET `/plants/:id/history` | view | last 50 events, newest first |
| POST `/plants` | edit | name, location, waterEvery>=1 (7), fertEvery (0), notes, optional `lastWatered` YYYY-MM-DD (event without user) |
| PATCH `/plants/:id` | edit | partial; 204 |
| DELETE `/plants/:id` | edit | 204, removes events |
| POST `/plants/:id/water`, `/fertilize`, `/undo` | edit | 204; fertilize on fertEvery 0 = 422; undo deletes the latest event of either kind |

Snapshot (shared, pushed `null`): `{today, plants[]}` sorted by `waterDays` asc. `waterDays`/`fertDays` = days until due (negative overdue; `fertDays` null when never).
Reminder: job `refresh`, once per local day from 08:00 when any plant has `waterDays <= 0`; store key `notified`, `dedupeKey plants:water:<day>`, keys `m.plants.notify.title|body` (vars count, names).
`dated.items`: id `plants:water:<id>`, kind `plant`, all-day; `start` = local midnight of the due day (overdue: household today) in the requesting user's zone (`localMidnightUtc`); `toggleUrl` null.
Limits: 200 plants (422), newest 100 events kept per plant (latest of each kind always kept), a repeat of the same kind within 60 s is ignored (204, no event). `lastWatered` must be a real date. Latest events are read per plant and kind in SQL.

## Flow

Mutation -> SQL -> `publish`: rebuild snapshot, `pusher.push(null)`, publish `query.changed {dated.items, plants}`. Due day = local day of last event (or creation day when none) + interval.

## Invariants / gotchas

- "Today" and event days use the household zone, never per-user zones (snapshot is shared).
- `host.config()` is async. Time only via `host.now()`; the job re-pushes so the day rolls over (15 min granularity).
- Edit controls need `level === 'edit' && isOwner` (client suite).
- Plant notes are visible to every viewer.

## Tests

`pnpm --filter @dash/module-plants test`; mock host `now` 2026-12-12T09:00Z, `setConfig`, `setUsers`.

## Extend here

New plant field: new migration id 2, `PlantRow`/`COLS`/`buildPlants`/`WirePlant`, schemas, Detail form. New event kind: extend `kind` handling in `lastEvents`.
