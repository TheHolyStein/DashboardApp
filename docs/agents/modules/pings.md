# pings

Admin-configured services/devices checked by `GET` every minute; shows up/down, response time, uptime. Module id `pings`, table prefix `m_pings_`.

## Files

Root: `modules/pings/`

| Path | Role |
|---|---|
| `manifest.ts` | zod schemas (`target`, `config`, `settings`), types (`Target`, `Config`, `Settings`, `Snapshot`, `DetailData`, `HistoryData`), `lanHostsOfTargets`, default `defineManifest` |
| `server/index.ts` | `defineServer`: migration 1, jobs `check`/`compact`, routes `/detail`, `/history`, snapshot push, notify/publish |
| `server/check.ts` | `pingTarget` (host.http GET, HEAD fallback), `advance` state machine, `TargetState`, `isTooLarge`, `statusMatches` |
| `server/samples.ts` | `SAMPLES_SQL`, tier constants, `insertRaw`, `compact`, `dropSeriesNotIn`, `history`, `uptime` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | tile: summary "N of M up" + per-target rows when `size.h >= 2` |
| `client/Detail.svelte` | detail pane: target list, uptime 24 h/30 d, range buttons 24h/7d/30d, `Chart` of `ms:<id>` |
| `client/stateLabel.ts` | `stateLabel(t, up)` -> `m.pings.up` / `m.pings.down` / `m.pings.checking` |
| `env.d.ts` | `*.svelte` module declaration |
| `fixtures/tile.json` | snapshot fixture (4 targets: nas up, router up, blog down, new null) |
| `fixtures/detail.json` | `DetailData` fixture (nas) |
| `tests/` | `check.test.ts` (job/server unit, routes, compact), `client.test.ts` (Svelte), `server.test.ts` (contract suite) |
| `package.json`, `tsconfig.json`, `vitest.config.ts` | package `@dash/module-pings`; `moduleVitestConfig()` |
| `README.md` | user-facing behaviour summary (keep in step with code) |

## Interfaces

Manifest: `scope: 'shared'`, `multiInstance: true`, `levels: ['view']`, icon `network`, tile default `{w:3,h:2}` min `{w:2,h:1}` max `{w:6,h:6}`.

Config (admin, `host.config`):
- `targets[]` (max 30): `{ id /^[a-z0-9][a-z0-9-]{0,39}$/, name 1-60, url http(s) <=500, kind 'lan'|'public' (default public), icon (default 'server'), expectStatus int (default 200; 0 or 100-599), alert bool (default false) }`. Ids unique.
- `lanHosts[]` (max 30): derived via `.overwrite` on every parse from `lan` targets' `URL.host`. Do not set.

Settings (instance, `host.instances`): `targetIds[]` (max 30, default []; empty = all targets).

Snapshot (`Snapshot`): `{ targets: [{ id, name, icon, up: boolean|null, ms: number|null, since: ISO|null }] }`. Pushed per instance via `createSnapshotPusher`.

Routes (all `view`, `instance: 'required'`):
- `GET /detail?id` -> `DetailData` `{ id, name, kind, up, ms, since, uptime: { h24, d30 } }` (uptime % 0-100, 2 decimals, null without samples). 404 no instance / unknown or hidden target. 422 bad query (parsed after instance check).
- `GET /history?series&from&to` -> `HistoryData` `{ series, points: [epochMs, v][] }`, max 600. `series` regex `^(ms|up):[a-z0-9][a-z0-9-]{0,39}$`; `to > from`; `from`/`to` coerced ints. 404 if target not visible to instance; 422 bad query.

Bus: publishes `device.offline` with `{ kind: 'ping', id, name }` on down flip. Subscribes: none.

Notifications: `host.notify` on flips only when `target.alert`. Down: level `warn`, title `<name> is down`, `titleKey m.pings.notify.down`, `vars {name}`, `dedupeKey pings:<id>`. Up: level `info`, `m.pings.notify.up`, title `<name> is back up`.

Outbound (manifest `outbound`): `lanDevice`, `publicUrl`. Used via `host.http.fetch(url, { method, as: 'text', timeoutMs: 5000, maxBytes: 65536, rule })`; rule = `lanDevice` if kind lan else `publicUrl`.

DB: migration `id: 1` -> `m_pings_samples(series TEXT, res INTEGER, t INTEGER, v REAL, PRIMARY KEY(series,res,t)) WITHOUT ROWID` + index `m_pings_samples_t (res, t)`. `res`: 0 raw, 60 minute avg, 3600 hour avg.

Store keys: `state:<targetId>` -> `TargetState { up, fails, since, ms }` (`host.store`). Read via `host.store.get`, written `host.store.set`, pruned via `host.store.keys('state:')`/`delete`.

Jobs:
| name | interval | mode | per |
|---|---|---|---|
| `check` | 60 s | always | module |
| `compact` | 3600 s | always | module |

Secrets: none.

i18n keys: `m.pings.{up,down,checking,loading,empty,summary,detail,since,uptime24,uptime30,latency,chart,pick,close,range,loadFailed,notify.down,notify.up}`. Summary uses `{up}`/`{total}` placeholders.

Client components exported: `Tile` (props `TileProps<Snapshot, Settings>`), `Detail` (props `DetailProps<Snapshot, Settings>`; uses `api.get('/detail', {id})`, `api.get('/history', {series:'ms:<id>', from: to-span, to})`, `Chart` from `@dash/ui`).

## Flow

1. `check` job: `readConfig` (zod parse; invalid -> `valid:false`, no targets, cleanup skipped).
2. `Promise.all(pingTarget)` for every configured target (parallel).
3. Per target: `advance(prevState, result, nowIso)` -> `{ state, flip }`; collect `up:<id>` (1/0) and `ms:<id>` (if ok) samples.
4. Persist `state:<id>` for all targets first, then `insertRaw` (one transaction). Order is deliberate: crash loses an alert, never repeats one.
5. If config valid: delete `state:*` keys not in config.
6. For each flip: `device.offline` publish on down; notify if `alert`.
7. `pushAll`: for each instance, `pusher.push(instance.id, snapshotOf(visibleTargets(config, settings), states))`.
8. `pingTarget`: GET; on `DashError('upstream', 'Response too large')` retry HEAD; HEAD 405/501 = up, else `statusMatches`. Other failures -> `{ok:false, ms:null}`. Only job abort propagates.
9. `compact` job (hourly): `compact(db, now)` (raw->minute after 24 h, minute->hour after 30 d, delete hour after 365 d; idempotent); then `dropSeriesNotIn` for valid config.
10. `/detail`: `targetOf` (instance check -> config -> settings visibility) -> state from store + `uptime` for `up:<id>` over 24 h and 30 d.
11. `/history`: tier = finest covering `from` (`tierCovering`); for res 3600 also appends tail from 60 and 0 newer than last point; if >600 points, bucket-average into <=600.
12. `onInstanceChange('removed')` -> `pusher.forget(instance.id)`.

## Invariants / gotchas

- Down = `FAILS_TO_DOWN` (2) consecutive failures; a single failure never flips. `advance` only emits `down` when `prev.up !== false`, so a persisted down target does not re-alert after restart.
- Recovery flip `up` only when `prev.up === false`; first success from `null` sets `up:true` with no notification.
- `since` changes only on up-value change (or first known value).
- Failed check sets `ms: null`; `ms` on success is `max(0, now - started)` using `host.now()`.
- Never `Date.now()`: time from `host.now()` (job) and `updatedAt` (client detail; the history window ends at snapshot time).
- Corrupt stored config must not delete state or samples (`valid` guard). Do not treat parse failure as "all targets removed".
- `isTooLarge` matches message text `/response too large/i`; it must stay in step with `apps/server/src/core/http/client.ts`.
- `lanHosts` is overwritten on each save; editing it is pointless. Lan hosts allow-list is what the `lanDevice` rule reads.
- `targetOf` uses a never-aborted `AbortController` signal inside `routes()` (route handlers have no signal).
- `history` assumes `res` tiers as above; coarse tiers lag (compact hourly), hence tail append.
- Target `url` can carry any path; `expectStatus` 0 = `status < 500`, otherwise exact match.
- Response bodies are read as text capped at 64 KiB; bodies are never stored.
- Snapshot carries no sensitive data; no secrets used.
- `device.offline` is published on down only, regardless of `alert`.

## Tests

Run: `pnpm --filter @dash/module-pings test` (Vitest; `moduleVitestConfig()`). Typecheck: `pnpm --filter @dash/module-pings typecheck`.

| File | Kind | Covers |
|---|---|---|
| `tests/check.test.ts` | unit, mock host (`createMockHostWithSetup`) | `check` job flips/notify/publish, `alert`, HEAD retry on too-large, corrupt config, instance `targetIds`, `expectStatus`, `advance`, config schema, routes via `createMockRouter`, history tail, `compact` job |
| `tests/client.test.ts` | Svelte component (`mount`/`flushSync`, `afterEach` unmount) | `runClientContractSuite(client, { tileFixture:'tile', detailFixture:'tile' })`; Tile summary and rows; Detail fetches `/detail` and `/history` |
| `tests/server.test.ts` | contract | `runServerContractSuite(server, { moduleDir })`; no `happyHttp`, no `viewWrites` (all routes GET) |

Run: `pnpm --filter @dash/module-pings test`.

Helpers: `createMockHostWithSetup(server, { now, prepare })`, `host.setConfig`, `host.setInstances`, `host.advance(ms)`, `host.pushed`, `host.published`, `host.notified`, `host.store.db`, `createMockRouter(server, host)` (`router.call(method, path, { level, instance?, query? })`), `loadFixture(moduleDir, name)`; from `@dash/module-kit/testing`. `runClientContractSuite` from `@dash/module-kit/client`.

Notes: `setup()` in `check.test.ts` replaces `host.http.fetch` with a URL-keyed behaviour map (number status, Error, or fn of opts). No live network. Time fixed to `2026-06-01T12:00:00Z`.

## Extend here

- New per-target field: add to `target` zod in `manifest.ts`; add to `Snapshot.targets` type and `snapshotOf` in `server/index.ts`; update `client/Tile.svelte` / `Detail.svelte`; fixture `fixtures/tile.json`; test in `server.test.ts`.
- New check type (e.g. TCP): extend `pingTarget` in `server/check.ts` and keep returning `PingResult`; never throw except on abort. Add host rule only if `manifest.outbound` allows it.
- Change thresholds: `FAILS_TO_DOWN` in `server/check.ts`; retention in `server/samples.ts` (`RAW_KEEP`, `MINUTE_KEEP`, `HOUR_KEEP`, `MAX_POINTS`). Retention changes also need `README.md` update and `compact`/`history` tests.
- New route: `r.get(path, { level: 'view', instance: 'required' }, handler)` in `routes()`; parse with `parseQuery` after instance check; test via `createMockRouter` in `server.test.ts`.
- New i18n string: wrap in `t('m.pings.<key>', 'fallback')` in client; add key to the list in Interfaces.
- New migration: append to `migrations` with `id: 2`; never edit id 1.
