# Focus (`modules/focus`)

Per-user focus timer (work rounds, breaks, every `longEvery`th break long). Server owns state; clients count down locally from `endsAt`. Module id `focus`, version 0.1.0, scope `user`, `multiInstance: false`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile sizes, zod `settings`, `Phase`, `breakMinutes`, `Snapshot`, `Stats`/`StatsDay` types, jobs, events, levels |
| `server/index.ts` | `defineServer`: migration 1, `setup`, `tick` job, `onInstanceChange`, `POST /action`, `GET /stats`, state/rev persistence, notify/publish |
| `server/machine.ts` | pure `step(state, action, now, settings)` transition; `IDLE`; `State`, `Action`, `PhaseEvent` types |
| `server/sessions.ts` | `m_focus_sessions` access: `logSession`, `sessionsSince`, `minutesByDay` |
| `server/time.ts` | `localDay(date, tz)`, `lastDays(today, n)`, `sinceDay(day)` (zone-safe lower bound) |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | 2x2 tile: ring, time left, phase, rounds today, one primary control (`data-edit`) |
| `client/Detail.svelte` | full controls (start/pause/resume/skip/reset), rounds, 14-day bar `Chart` |
| `client/Ring.svelte` | SVG progress ring; readout text with `data-value`; `role="img"` aria-label |
| `client/clock.svelte.ts` | `useClock(running, clock?)`: 1 s reactive `now`, ticks only while running |
| `client/timer.ts` | pure client helpers: `IDLE_SNAPSHOT`, `remainingSec`, `phaseTotalSec`, `phaseLabel`, `displaySec`, `fractionOf`, `mmss`, `accept` |
| `env.d.ts` | ambient `*.svelte` module declaration |
| `fixtures/tile.json` | sample `Snapshot` for the client contract suite (`tileFixture: 'tile'`) |
| `tests/machine.test.ts` | `step` unit tests (pure, no host) |
| `tests/sessions.test.ts` | `lastDays`/`localDay`/`sinceDay`/`minutesByDay` across Europe/Berlin DST |
| `tests/routes.test.ts` | `POST /action`, tick job, `GET /stats`, catch-up, session times via mock host/router |
| `tests/client.test.ts` | `timer.ts` helpers, Tile and Detail component behaviour, client contract suite |
| `tests/server.test.ts` | `runServerContractSuite(server, ...)` |
| `README.md`, `package.json`, `tsconfig.json`, `vitest.config.ts` | docs, deps (`@dash/contract`, `@dash/module-kit`, `@dash/ui`, `zod`), config |

## Interfaces

Manifest (`manifest.ts`):
- `settings`: `workMin` int 1-180 def 25; `breakMin` int 1-60 def 5; `longBreakMin` int 1-120 def 15; `longEvery` int 2-12 def 4; `autoStartNext` bool def false. Labels via `.meta({label})`.
- `tile`: default 2x2, min 2x1, max 4x4. `icon: 'timer'`. `config: {}`. `levels: ['view','edit']`.
- `publishes: ['focus.phase', 'timer.finished']`; `subscribes: []`; `outbound: []`.
- `jobs: [{ name: 'tick', intervalSec: 5, mode: 'always', per: 'module' }]`.
- Exports: `Phase = 'idle'|'work'|'break'`, `Settings`, `Snapshot`, `Stats`, `StatsDay`, `breakMinutes(round, s)`.

Snapshot (pushed to each placed instance of the owner, also returned by `POST /action`):
```
{ epoch: string, rev: number, phase, endsAt: ISO|null, pausedRemainingSec: number|null, completedToday: number, round: number }
```

HTTP (mounted under the module's route prefix):
- `POST /action`, level `edit`. Body `{ type: 'start'|'pause'|'resume'|'skip'|'reset' }` (zod enum; `tick` rejected 422). Returns Snapshot. Viewer gets 403.
- `GET /stats`, level `view`, query `days`. `days` coerced int 1-90, default 14. Returns `{ epoch, rev, days: [{date:'YYYY-MM-DD', minutes}] }`, oldest first, zero-filled, owner-zone local days.

Bus:
- publishes `focus.phase` `{ phase }` on every phase change (not on no-op actions).
- publishes `timer.finished` `{ id, label: 'Focus'|'Break' }` per ended phase; `id` = `newId(now)`.
- subscribes: none.

Notifications (`host.notify`): level `info`, `titleKey` `m.focus.notify.workEnded` ("Focus round finished") or `m.focus.notify.breakEnded` ("Break finished"), `userIds: [owner]`, `dedupeKey: focus:<id>`. Only for ended phases; not for skip.

DB:
- migration id 1: `m_focus_sessions (id TEXT PK, user_id TEXT, started_at TEXT ISO UTC, minutes INTEGER)` + index `m_focus_sessions_user (user_id, started_at)`. One row per completed focus round.

Store keys (`host.store`):
- `state:<userId>` = `Stored` = `State` + `day` (local day YYYY-MM-DD of owner zone).
- `rev:<userId>` = number (best-effort persisted revision).

Secrets: none. Settings: schema above. Client components exported: default `client/index.ts` only (Tile, Detail are passed to `defineClient`).

Jobs: `tick` every 5 s (see Flow).

## Flow

1. `setup`: load every `rev:*` key into `revs` Map; create runtime with `pusher = createSnapshotPusher(host)`, `epoch = newId(host.now())`, `started = false`.
2. All state mutations (routes, tick, instance changes) run through `exclusive()`, a promise chain.
3. `POST /action`: `transition(host, user, [{tick}, {type}])`. The tick first catches up phases that ended while idle.
4. `transition`: read `state:<owner>`, `normalise` (new local day, `completedToday = 0` virtually), fold `step` over actions at `now`, collect events.
5. If the result equals the raw stored record (`sameStored`), return snapshot with no write, no rev bump, no push.
6. Else `store.set(state:)`, then `bump(owner)` (sync, after write resolves), `persistRev` (best effort), build snapshot.
7. For each event: `announce` (work-ended: insert session with start `atMs - workMin*60000`; publish `timer.finished`; notify). If phase changed, publish `focus.phase`.
8. `pushOwner`: re-read `host.instances()`, push snapshot to each instance with `ownerId === owner`.
9. `tick` job (every 5 s): under `exclusive`; on first run pushes every instance its `currentSnapshot` (`started` flag). Then `transition(..., [{tick}])` for each `state:*` key (abortable by signal).
10. `onInstanceChange`: `removed` -> `pusher.forget(id)`; `added` -> push current snapshot to the new instance.
11. `GET /stats`: user zone -> `today` -> `lastDays(today, days)` -> `sessionsSince(since = sinceDay(first date))` -> `minutesByDay` bucket by each row's local day.
12. Client `Tile`/`Detail`: `held` snapshot updated from `data` prop via `accept`; `POST /action` answer also through `accept`; `serial()` serializes sends.
13. Client countdown: `useClock(() => held.endsAt !== null)` ticks 1 s only while running; `remainingSec` = ceil((endsAt - now)/1000), or `pausedRemainingSec`.
14. Detail: `loadStats()` on mount when `canEdit`, and again whenever `completedToday` changes.

## Invariants / gotchas

- Revision rule: `rev` bumps only after the store write resolves, and only on a real change. Never bump before the write.
- Per-owner `rev` persisted to `rev:<id>`; `epoch` changes each boot. Client `accept`: a new epoch always wins; same epoch needs `incoming.rev >= held.rev`. Do not compare epochs lexicographically.
- `exclusive()` must wrap any new read-modify-write of `state:*`, or updates can be lost.
- `step` is pure: `now` is always injected (`host.now()`); no `Date.now()`. Timestamps stored as ISO UTC.
- `tick` sets the next phase start at the previous `endsAt`, not at the tick time: late ticks do not shift the schedule; late ticks catch up several ends in order.
- Break length uses `round` after the increment: `breakMinutes(round)` is long when `round > 0 && round % longEvery === 0`.
- `skip` is not a completed round: no round/completedToday change, no session, no `timer.finished`, no notify. Skip from break goes to work.
- `reset` keeps `round` and `completedToday`; only phase/endsAt/pausedRemainingSec clear.
- `pause`/`resume`/`start` on wrong phase are no-ops (return same state object, no write, no push).
- `pausedRemainingSec` is ceil of seconds left; `resume` sets `endsAt = now + remaining`.
- `autoStartNext=false`: break end -> `idle` (publishes `focus.phase` `idle`); `true`: break end starts work at break end time.
- `completedToday` resets by local day of the owner zone (`users[].timeZone`, default `'UTC'`). The reset is virtual until the next write; stats and snapshots both use `normalise`.
- Invalid stored instance settings fall back to `settings.parse({})` defaults (`settingsOf`). Settings come from the owner's first placed instance.
- Session `started_at` is approximated as `endMs - workMin*60000` using the settings at the time of the transition; changing `workMin` mid-round can shift it.
- Stats: `sinceDay` subtracts one day from UTC midnight so rows from any zone are selected; bucketing is done in JS with `localDay`. Unknown zone falls back to UTC.
- Client shows `IDLE_SNAPSHOT` (rev -1, epoch '') until first data; `IDLE` idle readout is `workMin * 60` with full ring.
- Controls are never rendered unless `level === 'edit' && isOwner` (Tile: `data-edit` button; Detail: whole controls block and stats fetch). Server enforces `edit` on `/action`.
- Ring `aria-label` carries the readout (`'{time} left'`); the readout is also visible text.
- Detail chart points are `[epochSeconds of YYYY-MM-DDT12:00Z, minutes]`; `Chart` is from `@dash/ui`.
- `prefers-reduced-motion` disables the ring transition (`Ring.svelte`).
- i18n keys (all via `t(key, fallback)`): `m.focus.title`, `.work`, `.break`, `.ready`, `.start`, `.pause`, `.resume`, `.skip`, `.reset`, `.paused`, `.roundsToday`, `.ringLabel` (with `{time}`), `.failed`, `.detail`, `.last14`, `.minutes`, `.chart`, `.loadFailed`, `.notify.workEnded`, `.notify.breakEnded`.
- Module must not import other modules or `apps/*`; imports only `@dash/contract`, `@dash/module-kit`, `@dash/ui`, own files.

## Tests

- Run: `pnpm --filter @dash/module-focus test` (Vitest, `moduleVitestConfig()` from `@dash/module-kit/vitest`). Typecheck: `pnpm --filter @dash/module-focus typecheck`.
- `machine.test.ts`: pure `step` with `T0 = 2026-01-01T12:00Z`, `at(ms)` helper, `MIN`. No host.
- `routes.test.ts`: `createMockHostWithSetup(server, { now, prepare })` with `setInstances`, `setUsers`, `advance(ms)`, `setNow`, `published`, `pushed`, `notified`, `store.db.all(...)`. `createMockRouter(server, host).call(method, path, { level, body|query, user })`. Tick: `server.jobs!['tick']!({ host, instance: null, signal })`.
- `sessions.test.ts`: DST boundary (Europe/Berlin, 29 Mar 2026).
- `client.test.ts`: `vi.useFakeTimers()` + `setSystemTime`; `@testing-library/svelte` render/fireEvent; stub `ModuleApi` via `stubApi({post, get})`; `identityT`; `runClientContractSuite(client, { moduleDir, tileFixture: 'tile' })`.
- `server.test.ts`: `runServerContractSuite(server, { moduleDir })` (no `happyHttp`, no `viewWrites`).
- Fixture: `fixtures/tile.json`.

## Extend here

- New setting: add field with `.meta({label})` to `settings` in `manifest.ts`; use it in `server/machine.ts` (`Settings` is passed to `step`) and/or `client/timer.ts`; cover in `tests/machine.test.ts` and `tests/client.test.ts`.
- New phase action: add literal to `Action` union and `step` switch in `server/machine.ts`; add to `ActionInput` enum in `server/index.ts`; add a button in `client/Detail.svelte` (and `Tile.svelte` if primary); test in `tests/machine.test.ts` and `tests/routes.test.ts`.
- New event: add to `manifest.ts` `publishes`; publish in `transition`/`announce` in `server/index.ts`; assert in `tests/routes.test.ts`.
- New stats field: extend `Stats`/`StatsDay` in `manifest.ts`; compute in `GET /stats` handler and `server/sessions.ts`; update Detail chart mapping; test in `tests/routes.test.ts` and `tests/sessions.test.ts`.
- New table: add migration `id: 2` to `migrations` in `server/index.ts` (never edit migration 1); test via mock host store.
- New client helper: add pure function to `client/timer.ts` and unit-test in `tests/client.test.ts`.
