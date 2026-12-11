# Clock (`modules/clock`, id `clock`)

Time in any zone, per-user countdown timers, per-user world clocks, next calendar event. Multi-instance, scope `user`. No outbound requests (`outbound: []`).

## Files

| Path | Role |
|---|---|
| `manifest.ts` | `settings` zod schema, `Settings`, `Snapshot`, `TimerList` types, `defineManifest` (default export) |
| `server/index.ts` | `defineServer`: migration 1, `setup`, `tick` job, `calendar.event.upcoming` handler, `onInstanceChange`, routes; rev/epoch bookkeeping |
| `server/timers.ts` | timer limits, `timerInput` zod, `createTimer`, `dueTimers`, `markFired`, `listTimers`, `deleteTimer`, `purgeFired`, `toWire` |
| `server/snapshot.ts` | `buildSnapshot`, `pushSnapshots`, `nextKey`/`NEXT_PREFIX`, `Stamp` type, `NextEvent` |
| `server/zones.ts` | `zonesKey`, `zonesInput`, `normaliseZones`, `MAX_ZONES` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` (default export) |
| `client/Tile.svelte` | tile: theme clock face or built-in digital readout, date, next event countdown, up to 2 timers |
| `client/Detail.svelte` | detail pane: world clocks, timers (create/cancel), stopwatch |
| `client/format.ts` | `dateFormatter` (cached, UTC fallback), `formatTime`, `formatDate`, `formatRemaining`, `formatStopwatch` |
| `client/useNow.svelte.ts` | `useNow(opts, deps?)` reactive `now`, boundary-aligned timeout, pauses when hidden |
| `client/stopwatch.svelte.ts` | `createStopwatch(clock?)` local stopwatch with laps, pauses refresh when hidden |
| `env.d.ts` | ambient `*.svelte` module declaration |
| `package.json` | `@dash/module-clock`; scripts `test` (vitest run), `typecheck` |
| `tsconfig.json`, `vitest.config.ts` | extends base; `moduleVitestConfig()` from `@dash/module-kit/vitest` |
| `README.md` | user-facing module summary (settings, snapshot, routes) |
| `fixtures/tile.json`, `fixtures/detail.json` | `Snapshot` fixtures (epoch `boot-1`, rev 5, 2 timers, next event) |
| `tests/server.test.ts` | server logic, tick, events, routes, rev ordering (Vitest, node env) |
| `tests/client.test.ts` | Tile, useNow, Detail, stopwatch (Vitest + @testing-library/svelte) |
| `tests/Face.svelte`, `tests/theme.svelte.ts`, `tests/UseNowProbe.svelte` | test doubles: clock face, reactive theme seam, useNow harness |

## Interfaces

**Manifest** (`manifest.ts`): `id` clock, `version` 0.1.0, `icon` clock, `scope` user, `multiInstance` true, `levels` [view, edit], `tile` default 3x2 / min 2x1 / max 6x4.

**Settings** (per instance): `face` string `''` (theme default), `timeZone` string `''` (widget timezone; empty = viewer zone), `label` string max 40 `''`, `showSeconds` bool false, `hour12` bool false, `showDate` bool true, `showNextEvent` bool true.

**Snapshot** (pushed per instance, owner's data): `{ epoch: string, rev: number, timers: { id, label, endsAt, durationSec }[], nextEvent: { title, start } | null }`. Max 20 timers. `endsAt`/`start` ISO-8601 UTC.

**TimerList** (`GET/POST /timers`, `DELETE /timers/:id` body): `{ epoch, rev, timers }`.

**HTTP routes** (prefix is module route base, handled by module-kit):

| Method path | Level | Body | Returns / errors |
|---|---|---|---|
| GET `/timers` | view | - | `TimerList` (caller's active timers) |
| POST `/timers` | edit | `{ label, durationSec }` | `TimerList`; 422 `invalid` (bad input, >50 active) |
| DELETE `/timers/:id` | edit | - | `TimerList`; 404 `not_found` (also for others' timers) |
| GET `/zones` | view | - | `string[]` (caller's world clocks; `[]` default) |
| PUT `/zones` | edit | `{ zones: string[] }` (max 12) | saved `string[]`; 422 `invalid` for unknown zone; 422 for >12 |

**Bus**: publishes `timer.finished` payload `{ id, label }`. Subscribes `calendar.event.upcoming` (handler reads `event.userIds`, `event.start`, `event.title`).

**Notify**: `host.notify({ level: 'info', title: label || 'Timer finished', titleKey: 'm.clock.notify.finished', vars: { label }, userIds: [owner], dedupeKey: 'timer:<id>' })`.

**DB**: table `m_clock_timers` (migration id 1): `id TEXT PK, owner_id, label, ends_at, duration_sec INTEGER, fired INTEGER 0/1, created_at`. Indexes `m_clock_timers_due (fired, ends_at)`, `m_clock_timers_owner (owner_id, fired, ends_at)`.

**Store keys** (`host.store`): `rev:<userId>` (number, persisted revision); `next:<userId>` (`{ title, start }`, soonest upcoming calendar event); `zones:<userId>` (`string[]`). `store.keys('rev:' | 'next:')` used at startup and in tick.

**Jobs**: `tick`, every 5 s, mode `always`, per `module`.

**Secrets**: none. **Permissions**: view = read routes; edit = POST/DELETE/PUT.

**Client exports**: `Tile`, `Detail` (via `client/index.ts`). Detail props extend `DetailProps<Snapshot, Settings>` plus optional `clock?: () => number` (stopwatch injection). Tile props `TileProps<Snapshot, Settings>`.

**Theme seam**: Tile reads `getContext(THEME_CONTEXT_KEY)` (`ThemeSeam`: `id`, `clockFace?(id?) => Promise<Component<ClockFaceProps>>`). `ClockFaceProps`: `now, mode, size, showSeconds, hour12, timeZone, label?`.

**i18n keys** (all via `t(key, fallback)`), prefix `m.clock.`: `now`, `inMin.one|other`, `inHour.one|other`, `inDay.one|other`, `moreTimers`, `timer`, `notify.finished`, `worldClocks`, `zonesPersonal`, `loading`, `noZones`, `removeZone`, `remove`, `addZone`, `chooseZone`, `add`, `timers`, `noTimers`, `cancelTimer`, `cancel`, `timerLabel`, `minutes`, `seconds`, `durationInvalid`, `start`, `stopwatch`, `stop`, `lap`, `startWatch`, `reset`, `saveFailed`, `loadFailed`.

## Flow

1. **Create timer**: `POST /timers` (edit) → `createTimer`: zod `timerInput` (422 on fail) → count owner's unfired rows, refuse at 50 → INSERT with `ends_at = now + durationSec` → `afterTimerChange`: `bump(owner)` → `listOf` → `persistRev` (async) → `pushSnapshots` to owner's instances → return list.
2. **Delete timer**: `DELETE /timers/:id` → `deleteTimer` (owner-scoped) false → 404 → else same `afterTimerChange`.
3. **Fire timer**: `tick` → `dueTimers(now)` (fired=0, ends_at<=now) → per timer: `markFired` (before anything else) → `bump` → `persistRev` (not awaited yet) → `bus.publish('timer.finished')` (try/catch) → `host.notify` (try/catch) → await persist → `dirty = true`.
4. **Next event push**: `calendar.event.upcoming` → for each user: keep stored event if it is still upcoming and earlier; else `store.set(next:<u>)` → `bump` → `persistRev` → `pushSnapshots` for changed users' instances.
5. **Next event expiry**: `tick` with `s.hasNext` → scan `next:` keys → delete those with `start <= now` → bump + persist → recompute `hasNext`.
6. **Snapshot push**: `pushSnapshots(host, pusher, instances, stamp)` → `buildSnapshot` (reads stamp, awaits next-event get, then synchronous `listTimers`) → re-check instance still live → `pusher.push(instanceId, snapshot)`.
7. **Instance lifecycle**: `onInstanceChange('added')` pushes immediately; `'removed'` → `pusher.forget(id)`.
8. **Startup**: `setup` loads `rev:` keys into a Map, sets `epoch = newId(now)`. First `tick` pushes every instance once; `started` flips only after a successful push.
9. **Client tile**: `pushed` prop → applied if epoch differs or `rev >=` held. `useNow` (seconds only when `showSeconds` or a timer runs) → formats time/date → countdown from `nextEvent.start`. Face: `theme.clockFace(settings.face)` → on failure theme default → built-in `<time>` readout.
10. **Client detail**: owner only: `loadTimers()` (GET `/timers`) and GET `/zones` on mount, and re-load on visibility; every list goes through `applyList` (epoch/rev rule). Create/cancel/zone save: response → `applyList`; zone saves run through `serial()` on the latest local list.

## Invariants / gotchas

- **Rev rule (THE RULE)**: a writer bumps `rev` in the same synchronous step its change becomes visible (after SQLite write, or after awaited store write/delete resolves), never before. Persist is best effort; in-memory value wins.
- `buildSnapshot` reads the stamp before its only await and timers after: content may be newer than rev, never older.
- **Epoch**: every snapshot/list carries `epoch` (boot id). Different epoch always wins even with lower rev. Do not drop it: a lost `rev:` write must not strand clients.
- Shared pages (`isOwner` false): detail shows snapshot only, calls no routes, no edit controls. Routes answer for the caller, so their `rev` is a different counter. Never mix.
- `dueTimers` uses `ends_at <= now`; `listTimers` uses `ends_at > now`. A fired row is excluded from both.
- Limits (`server/timers.ts`): `MAX_LABEL` 40, `MAX_DURATION_SEC` 86400, `MAX_LISTED` 20 (applies to GET /timers too, not only the snapshot), `MAX_ACTIVE` 50 running per owner, `PURGE_AFTER_MS` 1 day (purge at most once an hour, `PURGE_EVERY_MS`). `MAX_ZONES` 12.
- `markFired` runs before publish/notify so a crash cannot fire twice. A publish/notify failure for one timer is logged and does not block others.
- Idle tick returns early (no `instances()`, no kv scan) once `started` and nothing due and `hasNext` false. Timer announced up to 5 s late.
- Expiry of `next:` happens only in `tick`; a stale next event can show as "now" for up to one tick (client also treats `minutes <= 0` as "now").
- Zones: `normaliseZones` validates against `Intl.supportedValuesOf('timeZone')` plus `UTC`; dedupe keeps first occurrence. Unknown stored zones render in UTC (`dateFormatter` fallback, warned once per locale/zone).
- Time: server uses `host.now()` only; client uses `new Date()` in `useNow` default clock (injectable via deps). Stopwatch uses `performance.now()` default.
- `useNow` re-arms one `setTimeout` to the next boundary (never a 1 s interval unless seconds on); paused while `document.hidden`.
- Stopwatch state is local to the pane, never saved.
- Tile must not render interactive content; tile frame opens detail. The time text appears exactly once (face label or readout); readout stays invisible-but-present while the face loads.
- Tile: `roomy` = `size.h >= 2`; at h 1 only face and label. `Tile` ignores pushed snapshots with lower rev of the same epoch.
- `Detail`: `data-edit` marks mutating controls; server enforces level regardless.
- `timeZone` for tile = `settings.timeZone || props.timeZone`.

## Tests

- Run: `pnpm --filter @dash/module-clock test` (vitest run). Typecheck: `pnpm --filter @dash/module-clock typecheck`. Whole suite: `pnpm check` / `pnpm test` from root.
- `tests/server.test.ts`: calls `runServerContractSuite(server, { moduleDir })`. Uses `createMockHostWithSetup(server, { now, prepare })` (fixed `START` = 2026-01-01T12:00Z, `setInstances`), `createMockRouter(server, host)`; `host.pushed` records pushes; `host.store.db` is the module DB. Covers timer logic, tick (fire, notify, purge, idle, failing publish), calendar handler, instance changes, startup retry, routes (view 403, 404, 422), zones, rev/epoch ordering.
- `tests/client.test.ts`: `runClientContractSuite` from `@dash/module-kit/client`; `loadFixture<Snapshot>(moduleDir, 'tile'|'detail')`; `identityT` from `@dash/ui`; `@testing-library/svelte` render/fireEvent; fake `ModuleApi` (`get/post/put/patch/delete` vi.fn). Covers Tile countdown, theme face loading/fallback, formatting, useNow timers (fake timers), Detail CRUD, double-submit, rev/epoch ordering, shared page, stopwatch.
- Test doubles: `tests/Face.svelte` (prints props), `tests/theme.svelte.ts` (`reactiveTheme(clockFace)` with reactive `id`), `tests/UseNowProbe.svelte`.
- Fixtures `fixtures/tile.json` and `fixtures/detail.json` share content (rev 5, epoch `boot-1`).

## Extend here

- **New setting**: add field with `.meta({ label, help, widget? })` to `settings` in `manifest.ts`; read it in `client/Tile.svelte` (`settings.x`) or `Detail.svelte`; cover in `tests/client.test.ts` via `settingsSchema.parse`.
- **New timer field**: add a new migration (`id: 2`) in `server/index.ts` (migration 1 is the one-shot table create; the code comment says the module has never shipped); update `Row`/`toTimer`/`toWire` in `server/timers.ts`; update `Timer` type and `TimerList`/`Snapshot` in `manifest.ts`; test in `tests/server.test.ts`.
- **New route**: `r.<method>(path, { level, body? }, handler)` inside `routes()` in `server/index.ts`. Mutations of owner data must call `afterTimerChange`-style: bump → list → persist → push. Reads that return owner data should stamp with `stamp(owner)`. Test in the `routes` describe block.
- **New bus event**: add to `subscribes`/`publishes` in `manifest.ts`, add handler under `on:` in `server/index.ts`.
- **New i18n string**: wrap with `t('m.clock.<key>', 'English fallback')` in Svelte.
- **Face props change**: `ClockFaceProps` comes from `@dash/contract`; the module builds them in `Tile.svelte` (`faceProps`).
