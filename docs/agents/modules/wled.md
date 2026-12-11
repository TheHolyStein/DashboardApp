# Lights (`wled`)

Switch, dim and colour WLED boards and groups of boards; pick effects; apply dashboard scenes. Module id `wled`, scope `shared`, `multiInstance: true`, levels `view`/`edit`. Talks to boards over plain HTTP through `host.http` (`rule: 'lanDevice'`); no WebSocket, no extra deps.

## Files

Paths relative to `modules/wled/`.

| Path | Role |
|---|---|
| `manifest.ts` | Zod schemas (`patch`, `settings`, `config`), `Patch`/`Settings`/`Config`/`BoardState`/`GroupState`/`Snapshot` types, `lanHostsOf`, `defineManifest` |
| `server/index.ts` | `createWledServer(opts)`: setup, teardown, jobs, `wled.apply.request` handler, routes, refresh/flash/restore logic |
| `server/wled-api.ts` | Board HTTP I/O: `readConfig`, `readBoard`, `writeBoard`, `apply`, `cachedNames`, `boardPresets`, `toWledState`, `mapBoard`, `resolveTarget` |
| `server/state.ts` | Pure poll bookkeeping: `Tracker`, `recordSuccess`/`recordFailure`, `prune`, `boardView`, `buildSnapshot` |
| `server/netscan.ts` | `discover(socketPath)`: newline-JSON request to netscan helper socket for `_wled._tcp` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail, Settings })` |
| `client/Tile.svelte` | Tile: one toggle per target, optional brightness sliders |
| `client/Detail.svelte` | Detail: scenes, groups, boards (cards), error/alert states |
| `client/Settings.svelte` | Instance settings: pick targets, brightness toggle, admin block |
| `client/BoardCard.svelte` | Card for one group or board: on/off, brightness, colour wheel, effects+presets |
| `client/BrightnessSlider.svelte` | Range 1..255, debounced send |
| `client/ColorWheel.svelte` | Hue/saturation wheel, pointer + arrow keys, debounced send |
| `client/EffectPicker.svelte` | Search box + effect buttons for one board |
| `client/AdminSettings.svelte` | Admin-only "Search the network" (`POST /discover`) |
| `client/model.ts` | `Target` view model, `targetsOf`, `tileTargets`, `groupOn`, `statusOf`, `pressedOf`, `patchBoard` |
| `client/optimistic.svelte.ts` | `createOptimistic` (rune-based overlay on snapshot), `sendPatch` |
| `client/color.ts` | `hsToHex`, `hexToHs` |
| `client/debounce.ts` | `debounce(fn, ms)` with `cancel`; `SLIDER_DEBOUNCE_MS = 150` |
| `env.d.ts` | `*.svelte` module declaration |
| `README.md` | Module overview (human-facing) |
| `package.json`, `tsconfig.json`, `vitest.config.ts` | Package scripts (`test`, `typecheck`); `moduleVitestConfig()` |
| `tests/` | api, client, routes, server, helpers (see Tests) |
| `fixtures/` | WLED JSON samples and `tile.json` (see Tests) |

## Interfaces

Routes (`defineServer.routes`):

| Method path | Level | Notes / errors |
|---|---|---|
| `GET /state` | view | returns `Snapshot`; if no board known yet, runs `refresh` first |
| `GET /me` | view | `{ admin: boolean }` (`role === 'admin'`) |
| `GET /presets` | view | dashboard scenes `config.presets` (`{id,name,state}`) |
| `POST /apply` | edit | body `{ target, patch }` xor `{ target, presetId }`; returns `{ ok: string[], failed: string[] }`; unknown preset 404 `not_found`; bad body 422 |
| `GET /boards/:id/effects` | view | `{ effects: {id,name}[], palettes: {id,name}[] }`; `RSVD` and `-` filtered out, ids kept as firmware index; unknown board 404 |
| `GET /boards/:id/presets` | view | `{ id, name }[]` from board `/presets.json`, sorted, empty slots skipped |
| `POST /discover` | edit | admin only, else 403 `forbidden`; returns `{ hosts: {name,ip}[], unavailable: boolean }` |

Bus:
- publishes `device.offline` `{ kind: 'wled', id, name }` (once per outage).
- subscribes `wled.apply.request`: fields read by handler: `target` (board id | group id | `all`), `preset` (scene id or name, case-insensitive), `on`, `color` (`#rrggbb`), `effect` (name, matched per board), `flash` (bool), `restore` (bool).

Jobs (`jobs`): `poll` every 15 s, `mode: 'whenViewed'`, `per: 'module'`; `presence` every 120 s, `mode: 'always'`, `per: 'module'`. Both call `refresh`.

Snapshot pushed via `createSnapshotPusher(host).push(null, snapshot)`:
- `Snapshot = { boards: BoardState[], groups: GroupState[] }`
- `BoardState = { id, name, icon, online, on, bri, color (#rrggbb of seg 0), fx, fxName, version: string|null }`
- `GroupState = { id, name, icon, boardIds, on: 'all'|'some'|'none', online: number, total: number }`

Patch (`manifest.ts:Patch`): `on?` bool, `bri?` int 0..255, `color?` `#rrggbb`, `fx?` int 0..255, `ps?` int -1..250 (board preset).

Settings (`manifest.ts:settings`): `targets: string[]` (max 64, default `[]`), `showBrightness: boolean` (default false).

Config (`manifest.ts:config`, admin form): `boards[]` (`id` regex `^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$`, `name` 1..60, `host` (IP or hostname, optional `:port`), `icon` default `wled`); `groups[]` (`id`, `name`, `icon`, `boardIds[]` max 64); `presets[]` (`id`, `name`, `state: Patch`); `lanHosts` derived by `.check(z.overwrite)` on every parse, do not edit. Limits: boards 64, groups 32, presets 64. Board and group ids unique together, `all` reserved.

Store keys (module store via `host.store`):
- `beforeColor`: `Record<boardId, Patch>`, state before first colour request (survives restart).
- `effects:<boardId>`, `palettes:<boardId>`: `{ at: epochMs, list: string[] }` (24 h TTL).

Notifications (`host.notify`): offline `dedupeKey` `wled.offline.<boardId>`, titleKey `m.wled.notify.offline`; admin warnings `dedupeKey` `wled.request.<key>`, titleKey `m.wled.notify.request`, `userIds` = admins.

Secrets: none.

Netscan socket: `DEFAULT_NETSCAN_SOCKET = '/run/dashboard/netscan.sock'` (`createWledServer({ netscanSocket })` overrides), provided by the launcher side of the network module.

Client exports: default `defineClient(...)` from `client/index.ts`; components `Tile`, `Detail`, `Settings` (`Settings` replaces the generated form).

i18n keys (all `m.wled.*`, English fallback inline): `loading, setup, notSetUp, offlineBadge, brightnessOf, brightness, failed, detail, scenes, sceneTarget, everything, groups, boards, close, turnOn, turnOff, more, color, boardPresets, presetsFailed, noPresets, effectSearch, effectsFailed, noEffects, effects, scenesFailed, targets, targetsHelp, stateFailed, showBrightness, addBoards, addHelp, discover, discoverFailed, noScanner, noneFound, offline, on, some, off, notify.offline, notify.request`.

## Flow

1. Poll (`poll`/`presence` job or `GET /state` when empty) → `refresh`: shared `inflight` promise, so concurrent callers share one round.
2. `doRefresh`: `readConfig` → `prune(tracker, config)` → `readBoard` for every board in parallel (`/json/state`, `/json/info`, effect names via `cachedNames`), 2 s timeout each.
3. Success → `recordSuccess`; failure → `recordFailure` (offline after 3 consecutive; returns true once) → `device.offline` + `notify`.
4. Boards with `needsRestore` that answered and have no active flash → `restoreBoard`.
5. `push(config)` → `buildSnapshot` → pusher. Snapshot = `boardView` per board (last good reading, `online` flag) + group aggregates.
6. `POST /apply` / `wled.apply.request` → `applyNow`: `apply()` → `writeBoard` per board (`POST /json/state`, `toWledState`) via `Promise.allSettled`.
7. `applyNow` (remember=true) updates `tracker.last` optimistically for `ok` boards (color lowercased), then `push(readConfig)`.
8. Colour request (no `flash`): before first colour write, `readBoard` the board, store its `patchOf` in `beforeColor` and persist (`saveBeforeColor`).
9. `restore: true` request: for each target board with remembered state → delete memory → `restoreBoard`; then persist.
10. `flash: true`: `flashBoard` → `readBoard` (skip flash if unreachable) → `applyNow(…, remember=false)` with `FLASH` → `setTimeout(2000)` → `restoreBoard(before)`.
11. `restoreBoard`: 2 attempts; on failure stays in `needsRestore`, retried after next good poll.
12. Teardown: clear flash timers, restore pending flashes + `needsRestore` with 2 s race.
13. Client Tile/Detail: `createOptimistic(() => data)` → `sendPatch` → `api.post('/apply', {target: target.id, patch})` → `settle`/`revert`; next snapshot drops settled overlay.
14. Sliders/wheel: local draft updates at once, `debounce(…, 150)` sends once.

## Invariants / gotchas

- `lanHosts` is derived; `config.check(z.overwrite)` recomputes it each parse. `lanDevice` outbound rule reads that key. Do not hand-edit or write it from routes.
- Only `host.http` for LAN calls, always `http://${board.host}${path}`, `LAN = { rule: 'lanDevice', timeoutMs: 2000 }`. Only configured board addresses are reachable under this rule (`lanHosts`).
- Route levels: every mutating route is `edit` (`/apply`, `/discover`); `/discover` also checks `role === 'admin'` in the handler (client-side hiding is not the protection).
- `wled.apply.request` runs with `new AbortController().signal` (never aborted); routes do the same for `GET /boards/:id/*`.
- `toWledState` throws `DashError('invalid')` on non-`#rrggbb`; `apply()` calls it before any send, so bad patches send nothing.
- Unknown target in `apply()` throws `not_found` before sending; in the event handler it warns admins instead.
- Unknown effect name for a board: warn log only, board gets `base` patch if non-empty, else skipped.
- Unknown preset in event: admin warning, nothing sent. Preset match is by id OR name, case-insensitive.
- `patchOfRequest` only validates colour; `on`/`color`/`preset` are merged into one patch.
- `flashBoard` skips when a flash is already active or `needsRestore` is set, so the original state is kept (double flash restores original, not white).
- Flash is not recorded as board state (`remember=false`); colour request memory is taken before the write, and only once per board (`has` guard), so warn/crit/ok sequences restore the original.
- Memory survives restart via store key `beforeColor`; drops key when empty.
- `GET /state` on a cold start refreshes once (avoids "everything offline" before first poll).
- Offline announcements: exactly once per outage (`recordFailure` returns true only at transition); clear on first good poll.
- Board ids in effect lists come from firmware array index (`id = index`), not filtered index; keep it that way.
- Client: `sendPatch` never throws (async errors not caught by svelte boundary); errors are shown via local `error` state.
- Client brightness slider min is 1, server `bri` min 0.
- `optimistic.svelte.ts` must be created during component init (registers `$effect`).
- `Target.color` = colour of first reachable lit board (or first reachable); `bri` = mean of lit reachable boards.
- Time: `host.now()` used for cache TTL (not `Date.now()`); no wall-clock timestamps in snapshots.
- Board `host` regex forbids scheme, path, credentials.
- Config changes take effect on next `readConfig` call (every route and handler re-reads).

## Tests

Run: `pnpm --filter @dash/module-wled test` (Vitest, `moduleVitestConfig`). Typecheck: `pnpm --filter @dash/module-wled typecheck`.

| File | Kind | Covers |
|---|---|---|
| `tests/api.test.ts` | unit | `mapBoard` from json-state fixture, `toWledState` hex to seg col, `apply` to group + partial failure, unknown target `not_found`, `config` lanHosts + duplicate ids |
| `tests/server.test.ts` | server contract (`runServerContractSuite`) + behaviour | poll push, 3-strike offline, recovery, `wled.apply.request` (preset, unknown target/preset, effect per board, flash, restore), flash safety, restore memory across restart |
| `tests/routes.test.ts` | HTTP via `createMockRouter` | `/state` first-poll refresh, `/apply` partial failure and optimistic view, `presetId` 404/422, effect cache 24 h, board presets, `/presets`, `/discover` (403 non-admin, no socket, mDNS via temp unix socket) |
| `tests/client.test.ts` | Svelte component (`mount`, `runClientContractSuite`) | Tile toggle/optimistic/revert, offline/view-only, target order, slider debounce; Detail scenes, effects search, presets, keyboard wheel; `color` round-trip; Settings targets, admin gating, discovery |

Helpers (`tests/helpers.ts`):
- `config`: 3 boards (`desk` .40, `shelf` .41, `porch` .42), groups `living` (desk, shelf) and `outside` (porch), presets `cozy`, `off`.
- `setup(srv?, {ok?})` → `{ host, router, job(name) }`; users `a1` admin, `m1` member; `ok:false` leaves board responses unset.
- `respondOk(host, ids?)`: canned responses for `/json/state|info|effects|palettes` and `/presets.json` on `192.168.1.<n>`.
- `posts(host)`: parsed POST requests from `host.requests`.
- `flaky(host)`: returns a Set of host substrings; requests to them reject (EHOSTUNREACH).
- `dir`: module root for `loadFixture`.

Fixtures (`fixtures/`): `json-state.json` (on, bri 128, seg 0 col #ff8800 fx 2), `json-info.json` (ver 0.14.4, name WLED Desk), `json-effects.json` (9 names incl. `RSVD`), `json-palettes.json`, `presets.json` (slots 0,1,2,4), `tile.json` (snapshot sample for client tests).

## Extend here

- New board read field: extend `WledState`/`WledInfo` zod in `server/wled-api.ts`, map in `mapBoard`, add to `BoardState` in `manifest.ts`, update `boardView` default in `server/state.ts`, then fixtures and `tests/api.test.ts`.
- New patch field (e.g. transition): add to `patch` zod in `manifest.ts`, map in `toWledState` (`server/wled-api.ts`), mirror in `client/model.ts:patchBoard`, add UI in `BoardCard.svelte`; test in `tests/api.test.ts` and `tests/routes.test.ts`.
- New event field for `wled.apply.request`: read it in the handler in `server/index.ts`, document here; test in `tests/server.test.ts`.
- New route: add `r.get/post` in `routes(r, host)` with `level` (`edit` for mutation, plus role check if admin-only); test in `tests/routes.test.ts` using `setup()`.
- New client string: wrap in `t('m.wled.<key>', 'English')` in the component; add key to the list above.
- New job: add to `manifest.ts:jobs` and `server/index.ts:jobs`; test via `job(name)` from `setup()`.
- New component: put in `client/`, export via `client/index.ts` only when it is a surface (Tile/Detail/Settings).
