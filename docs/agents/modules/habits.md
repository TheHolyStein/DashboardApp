# habits (`modules/habits`)

Per-user daily habit checkboxes with streaks and a 84-day heatmap, counted in the owner's saved time zone. Scope `user`, `multiInstance: false`, no settings.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, name, tile sizes, `midnight` job, `levels`, empty `settings`/`config`; exports `Snapshot`, `SnapshotHabit`, `HabitView`, `HabitList`, `HeatDay` |
| `server/index.ts` | migration 1, `setup`, `jobs.midnight`, `onInstanceChange`, `routes`; default export = `createServer()` |
| `server/streaks.ts` | `ALL_DAYS`, `addDays`, `weekdayIndex`, `isScheduled`, `streak` (pure) |
| `server/dates.ts` | `DAY_MS`, `utcMidnight`, `localDate(at, zone)`, `dayDiff(to, from)`, `isDate` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | tile: scheduled habits, checkbox per habit (owner+edit), `done/total` |
| `client/Detail.svelte` | detail: streaks, heatmap, last-7-day checks, archive, add form (owner+edit) |
| `client/model.ts` | `newer`, `toSnapshot`, `weekdayLabel`, `lastDays`, `WEEK_LABEL_DATES` |
| `fixtures/tile.json` | snapshot fixture (`tileFixture: 'tile'`) for client contract suite |
| `tests/streaks.test.ts` | streak, weekday, local-date, DST, `isDate` unit tests |
| `tests/routes.test.ts` | route + midnight-job tests via mock host/router |
| `tests/server.test.ts` | `runServerContractSuite` |
| `tests/client.test.ts` | `runClientContractSuite` + `model.ts` unit tests |
| `README.md` | module doc (rules, data, routes); keep in sync when behaviour changes |
| `package.json`, `tsconfig.json`, `vitest.config.ts`, `env.d.ts` | package/build/test config; `env.d.ts` declares `*.svelte` |

## Interfaces

Manifest: `id 'habits'`, `version 0.1.0`, `icon 'habit'`, `scope 'user'`, `tile` default `{w:3,h:2}` min `{w:2,h:1}` max `{w:6,h:6}`, `levels ['view','edit']`, `publishes []`, `subscribes []`, `outbound []`.

Job: `midnight`, `intervalSec 600`, `mode 'always'`, `per 'module'`. Pushes snapshots for all instances via `createSnapshotPusher` (only changed content is sent).

HTTP (module prefix; README gives `/api/m/habits/`):

| Method path | Level | Body | Returns / errors |
|---|---|---|---|
| `GET /habits` | view | - | `HabitList` (caller's habits, archived included) |
| `POST /habits` | edit | `{ title 1-60, icon 1-8 (default '✔'), daysMask 1-127 (default 127) }` | `HabitList` |
| `PATCH /habits/:id` | edit | any of `{ title, icon, daysMask, archived }`, at least one | `HabitList`; 404 not owner/missing; 422 empty patch |
| `PUT /habits/:id/check` | edit | `{ date: YYYY-MM-DD, done: boolean }` | `HabitList`; 404; 422 non-date, date outside today..today-6, archived |

Viewer (`level view`) on write routes gets 403 (enforced by host).

Bus events: none published or subscribed.

DB (migration id 1):
- `m_habits_habits(id TEXT PK, owner_id TEXT, title TEXT, icon TEXT, days_mask INTEGER, archived INTEGER DEFAULT 0)`, index `m_habits_habits_owner (owner_id)`.
- `m_habits_checks(habit_id TEXT, date TEXT, PK (habit_id, date))`.

Store keys: `rev` (number, module revision; restored in `setup`).

Secrets: none. Settings schema: `z.object({})`. Config: `z.object({})`.

Snapshot (`Snapshot`): `{ epoch, rev, date, habits: SnapshotHabit[] }`; `SnapshotHabit = { id, title, icon, doneToday, scheduledToday, current }`; archived habits omitted.

`HabitList`: `{ epoch, rev, date, habits: HabitView[] }`; `HabitView = SnapshotHabit & { daysMask, archived, best, heatmap: HeatDay[] }`; `HeatDay = { date, scheduled, done }`; heatmap is 84 days ending today, oldest first.

Client exports: `Tile` (props `TileProps<Snapshot, Settings>`), `Detail` (props `DetailProps<Snapshot, Settings>`), both via `client/index.ts`.

i18n keys (fallback in parens): `m.habits.title`, `nothingToday`, `doneToday`, `done`, `open`, `loading`, `saveFailed`, `loadFailed`, `detail`, `current` ("day streak"), `best`, `doneIn12Weeks`, `heatLabel`, `archive`, `none`, `newLabel`, `days`, `add`, `close`.

UI deps: `Button`, `serial` from `@dash/ui`; `abortable`, `createSnapshotPusher`, `defineServer`, `newId` from `@dash/module-kit`; `DashError`, `HostServices` from `@dash/contract`.

## Flow

1. Write (`POST`/`PATCH`/`PUT check`): validate body (zod) → zone via `zoneOf` (`host.users()`, UTC fallback) → DB write.
2. `afterWrite`: `bump()` rev synchronously → `listOf` builds the caller's list at that stamp → `persistRev` started (before any await) → `pushAll` (errors logged, not thrown) → await persist → return list.
3. `pushAll`: read stamp first → `host.instances()` + `host.users()` → build per-instance snapshot with owner zone and `host.now()` → re-read instances, push only still-live ones via pusher.
4. Midnight job (every 600 s): `pushAll(host, signal)`; pusher suppresses unchanged snapshots, so a date change at owner midnight is pushed within 10 min.
5. Instance removed: `onInstanceChange('removed')` → `pusher.forget(id)`; other changes → `pushAll`.
6. Tile: receives pushed snapshot → `held = newer(held, next)` → checkbox `PUT /habits/:id/check` with `held.date` → applies answer via `newer(held, toSnapshot(list))`; on error restores checkbox and shows alert.
7. Detail: owner → `GET /habits` on mount → all writes go through `serial(...)` so each answer is the list after prior changes. Non-owner → renders pushed snapshot read-only.

## Invariants / gotchas

- Rev and epoch: `epoch = newId(now)` per boot; clients apply a new epoch unconditionally, within an epoch only `rev >= held.rev`. Keep `bump()` synchronous with the write and before `listOf`.
- Stamp before awaits in `pushAll`/`afterWrite`; content read after awaits. Content may be newer than stamp, never older.
- No `Date.now()`: time from `host.now()`; zone from `host.users()` read per call, so no stale zone.
- Local dates: `localDate` uses `Intl` with the zone; unknown zone → UTC. `addDays`/`dayDiff`/`weekdayIndex` use UTC arithmetic on `YYYY-MM-DD` text (DST-safe). Do not mix `Date` local methods in.
- `daysMask` bit 0 = Monday .. bit 6 = Sunday; `ALL_DAYS = 127`; mask 0 rejected (min 1).
- Streak: unscheduled days neither break nor extend; today not done does not break (current ends yesterday). `best` from full history since earliest check.
- Check window: `dayDiff(today, date)` in 0..6 only; `isDate` rejects `2026-02-29`-like values. Future dates rejected.
- Archived habits: excluded from snapshot and from client `toSnapshot`, but still listed by `GET /habits`; cannot be checked (422).
- `PATCH` uses `COALESCE(?, col)`; `archived` sent as `Number(bool)`; `null` means no change.
- Ownership: every query filters `owner_id = ?`; other users' habits yield 404 not 403.
- `INSERT OR IGNORE` for check done; `DELETE` for undone (idempotent).
- `createServer()` keeps state in a closure created in `setup`; never at module scope.
- Snapshot carries no `daysMask`/heatmap (keeps push small).
- Detail `add` resets title only after success; empty name or mask 0 sets the save-failed flag without a request.
- Svelte: `svelte:boundary` does not catch async errors; handle rejections in the component (as `send` does).
- Tile/Detail show a loading line until first `data`/`GET` arrives.
- Heatmap cell: `done`, `missed` (scheduled, not done), `off` (unscheduled).
- README rules must match code (README is the human contract; check on change).

## Tests

- Run: `pnpm --filter @dash/module-habits test` (Vitest, `moduleVitestConfig()` from `@dash/module-kit/vitest`). Typecheck: `pnpm --filter @dash/module-habits typecheck`.
- `tests/streaks.test.ts`: pure; fixed 2026 dates; Berlin spring-forward and New York fall-back cases.
- `tests/routes.test.ts`: `createMockHostWithSetup(server, { now, prepare })`, `host.setUsers`, `host.setInstances`, `host.setNow`, `host.pushed`; `createMockRouter(server, host).call(method, path, { level, user?, body? })`. Users `u1` (Europe/Berlin), `u2` (UTC); instance `i1` owned by `u1`.
- `tests/server.test.ts`: `runServerContractSuite(server, { moduleDir })`.
- `tests/client.test.ts`: `runClientContractSuite(client, { moduleDir, tileFixture: 'tile' })` plus model tests.
- `fixtures/tile.json`: snapshot rev 7, date `2026-11-18`, 3 habits (one unscheduled).
- No network; time fixed via `now` option.

## Extend here

- New field on a habit (e.g. colour): add column via new migration `id: 2` in `server/index.ts` (never edit migration 1); extend `HabitRow`, `NewHabit`/`PatchHabit` zod, `viewsOf`, `HabitView` in `manifest.ts`; decide if it belongs in `SnapshotHabit` (keep small); update `toSnapshot` in `client/model.ts`, `client/Detail.svelte` form; update `fixtures/tile.json` if snapshot shape changes; add route test in `tests/routes.test.ts`; update `README.md`.
- New route: `r.<method>('/habits/...', { level, body }, handler)` inside `routes(r, host)`; for writes call `afterWrite(host, userId, zone)` after the DB write; scope queries by `owner_id`; add tests in `tests/routes.test.ts` (check 403 for view and 404 for other owner).
- New time rule: put pure logic in `server/dates.ts` or `server/streaks.ts`; test in `tests/streaks.test.ts` with DST dates.
- New client model logic: put in `client/model.ts`, test in `tests/client.test.ts`.
- New i18n string: wrap in `t('m.habits.<key>', 'English fallback')` in the `.svelte` file.
- Background change (e.g. another cadence): edit `manifest.ts` `jobs` and keep `pushAll` idempotent; run `pnpm --filter @dash/module-habits test`.
