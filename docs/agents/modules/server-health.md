# Server Health (`modules/server-health`)

CPU, memory, temperature, disk of the host running the dashboard; history per series; warn notifications. Level `view` only; no settings/config; no outbound (`outbound: []`).

## Files

| Path | Role |
|---|---|
| `manifest.ts` | `defineManifest`: id, tile sizes, jobs, levels; exports `SERIES`, `SeriesName`, `Snapshot`, `History` |
| `server/index.ts` | `createServer(overrides?)`: migration, setup, jobs `sample`/`watch`/`compact`, `GET /history`; default export `createServer()` |
| `server/read.ts` | `Sources` injection, `defaultSources`, `cpuPct`, `memPct`, `diskPct`, `lastBackupAt`, `readSnapshot` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | 3x2 tile: four headline figures; uptime/load/backup at h>=2 |
| `client/Detail.svelte` | live facts, range buttons (1h/24h/7d/30d), one `Chart` per series from `/history` |
| `client/format.ts` | `formatPct`, `formatTemp`, `formatNumber`, `formatUptime`, `formatDateTime` |
| `env.d.ts` | `*.svelte` module declaration |
| `README.md` | short module summary (existing; not authoritative over code) |
| `package.json`, `tsconfig.json`, `vitest.config.ts` | `test` = `vitest run`, `typecheck` = `tsc --noEmit`; vitest via `moduleVitestConfig()` |
| `tests/server.test.ts` | watch alerts, cpu sampling, history tiers, compact; runs `runServerContractSuite` |
| `tests/read.test.ts` | parsers and `readSnapshot` against `fixtures/` |
| `tests/client.test.ts` | Tile sizes/values, Detail fetch args, failed-history alert; runs `runClientContractSuite` (tileFixture `tile`) |
| `fixtures/proc/{stat,stat.1,stat.2,meminfo,loadavg,uptime}` | fake /proc; `stat.1`/`stat.2` give cpu 50 % |
| `fixtures/sys/class/thermal/thermal_zone0/temp` | 47500 (47.5 °C) |
| `fixtures/sys-empty/.gitkeep` | no thermal zone case |
| `fixtures/statfs.json` | disk: blocks 10000, bfree 1400, bavail 1400 (86 %) |
| `fixtures/tile.json` | Snapshot sample (cpu 30, mem 75, temp 47.5, disk 86, uptime 93784, load 0.42, backup 2026-01-01T03:00Z, rss 120.5) |

## Interfaces

**Manifest** (`manifest.ts`): id `server-health`, scope `shared`, multiInstance `false`, icon `server`, version `0.1.0`.
- tile: default `{w:3,h:2}`, min `{w:2,h:1}`, max `{w:6,h:4}`, `staleAfterSec: 180`.
- levels `['view']`. settings and config `z.object({})`.
- jobs: `sample` 30 s `whenViewed` per module; `watch` 300 s `always` per module; `compact` 3600 s `always` per module.

**Types**
- `Snapshot`: `cpuPct: number|null`, `memPct`, `tempC: number|null`, `diskPct`, `uptimeSec`, `load1`, `lastBackupAt: string|null` (UTC ISO), `appRssMb`.
- `History`: `{ series: SeriesName; points: Array<[epochMs, value]> }`.
- `SERIES = ['cpu','mem','temp','disk']`.

**HTTP**
- `GET /history` level `view`. Query: `series` (enum, required), `from` (int ms, optional), `to` (int ms, optional). Defaults: `to = now`, `from = to - 24h`.
  - Returns `History`, at most 600 points, oldest first, values rounded to 1 decimal.
  - `from >= to` or unknown series → 422 (`DashError('invalid')`; query enum failure also 422 per tests).

**Bus events**: none published or subscribed (`publishes: []`, `subscribes: []`).

**Notifications** (`host.notify`, level `warn`, `dedupeKey: server-health:<key>`, `titleKey`/`bodyKey` `m.server-health.alert.<key>.title|body`, `vars`):
- `disk`, `temp`, `mem`, `backup`.

**Snapshot push**: `createSnapshotPusher(host)`; `sample` calls `push(null, snap)`. Only `sample` pushes; `watch` and `compact` do not.

**DB**: migration id 1 creates `m_server_health_samples(series TEXT, res INTEGER, t INTEGER, v REAL, PK(series,res,t))`.
- `res`: 0 raw, 1 minute avg, 2 hour avg (`RAW`, `MINUTE`, `HOURLY` consts).

**Secrets / store keys / settings**: none. No `host.secrets`, no `host.store` keys beyond the table.

**Paths read**: `/proc/stat`, `/proc/meminfo`, `/proc/uptime`, `/proc/loadavg`, `/sys/class/thermal/thermal_zone*/temp` (hottest, °C), `fs.statfs(dataDir)` (nearest existing ancestor), newest file mtime in `<dataDir>/backups` (subdirs ignored).

**Client exports**: default `defineClient`. Tile props `TileProps<Snapshot>`; Detail props `DetailProps<Snapshot>` (uses `api.get('/history', {series, from, to})`).

**i18n keys used** (fallback English in parens):
- `m.server-health.{cpu,mem,temp,disk,uptime,load,backup,noBackup,loading,appMem,detail,range,loadFailed}`
- `m.server-health.alert.{disk,temp,mem,backup}.{title,body}`

## Flow

1. Install/setup: `setup(host)` builds `sources = {...defaultSources(dataDir), ...overrides}`, seeds `stat` from `/proc/stat` (best effort), creates `state` with `stat: {sample, watch}` both seeded.
2. `sample` (30 s, viewed only): `readSnapshot(sources, s.stat.sample)` → store `cpu` (if not null), `mem`, `disk`, `temp` (if not null) in one transaction at `host.now()` res 0 → `pusher.push(null, snap)`.
3. `watch` (5 min): own stat chain → store same rows → `alert` checks disk, temp (2 consecutive >80), mem (2 consecutive >90), backup (>48 h, only if backup file exists).
4. `compact` (hourly): in one transaction: roll raw→minute (`INSERT OR IGNORE`, complete minutes before `floorTo(now, MIN)`), minute→hour (before `floorTo(now, HOUR)`), then delete raw <`now-24h`, minute <`now-30d`, hour <`now-365d`.
5. `GET /history`: pick start tier `tierFor(now - from)`; for each tier from coarse to raw, add `(res, lo, to)` range where `lo` advances past the last row of the coarser tier (`lo = MAX(t)+TIER_WIDTH[res]`). Single SQL `GROUP BY (t - from)/width` with `width = floor((to-from)/600)+1`, `AVG(t)`, `AVG(v)`, value rounded to 0.1.
6. Detail: on mount/range/updatedAt change, fetches all four series with `from = updatedAt - range`, `to = updatedAt` (no query if updatedAt invalid); on any rejection shows `role="alert"`.

## Invariants / gotchas

- Inlined SQL numbers: `from`, `to`, widths and tier widths are inlined as integers; a JS number bound as a parameter becomes REAL in SQLite and makes `t / ?` fractional. Keep that when editing `compact`/`/history`.
- CPU is a delta between two /proc/stat readings. `sample` and `watch` each keep their own previous text; they must not share it (test "a sample run right after a watch run..."). First run without a seed gives `cpuPct: null` and no `cpu` row.
- `tempC` null (no thermal zone) skips the temp row and the temp alert count resets to 0.
- Alerts are edge-triggered: `state.active` Set; condition false clears the key so it can re-notify. In-memory only; `dedupeKey` is what folds repeats across restart.
- Disk alert is immediate (>85 %, strict). Temp (>80 °C) and mem (>90 %) need `CONSECUTIVE_RUNS = 2` `watch` runs; any non-hot run resets the counter.
- Backup alert: no `backups` directory or empty directory means "not configured", no alert.
- `lastBackupAt` = file mtime, not host.now(); `now` for the age check is `host.now()`.
- Time: all stored `t` from `host.now().getTime()`; `compact` cutoffs derived from `host.now()`. No `Date.now()` in module logic. (`read.ts` uses `Date` only for `toISOString` of mtime.)
- Percentages: 0..100, one decimal (`clampPct`, `round1`). `memPct` = 1 − MemAvailable/MemTotal. `diskPct` = used/(used+bavail) like `df`.
- Tiers: a `from` older than 24 h reads minute rows; >30 d reads hour rows; retention matches (raw 24 h, minute 30 d, hour 365 d).
- Retention is applied only after rollup in the same transaction, so a stopped `compact` loses nothing.
- `createServer(overrides)` spreads `overrides` over `defaultSources(host.paths.dataDir)`, so a test may override any `Sources` field, `dataDir` included; production code passes nothing.
- Svelte: Tile is not interactive (frame opens detail). Detail is read-only, no edit controls.

## Tests

- Run: `pnpm --filter @dash/module-server-health test` (vitest run). Typecheck: `pnpm --filter @dash/module-server-health typecheck`.
- `tests/server.test.ts`: `boot()` copies `fixtures/proc` and `fixtures/sys` into a tmp dir, uses `createMockHost(manifest, {now: NOW, dataDir})`, `applyMigrations`, `createMockRouter`. Helpers: `setStat`, `setTemp`, `setMemPct`, `setDiskPct`, `run(job)`. Host helpers: `host.advance(ms)`, `host.notified`, `host.pushed`, `host.store.db`. `NOW = 2026-03-10T12:00:00Z`.
- `runServerContractSuite(server, {moduleDir})` and `runClientContractSuite(client, {moduleDir, tileFixture:'tile'})` run shared contract checks.
- `tests/read.test.ts`: parser values against fixtures (cpu 50, mem 75, disk 86, temp 47.5).
- `tests/client.test.ts`: `loadFixture(moduleDir, 'tile')`, `identityT`, `flushSync/mount/unmount` from svelte, failing `ModuleApi` stub.

## Extend here

- **New alert**: add an `alert(host, s, '<key>', condition, {title, body, vars})` call in `watch` in `server/index.ts`; add `m.server-health.alert.<key>.title` and `.body` i18n strings. Add a test in `tests/server.test.ts` using `boot()` and `run('watch')`; check `host.notified`.
- **New series**: add to `SERIES` in `manifest.ts`; then update `Record<SeriesName, ...>` objects in `client/Detail.svelte` (`names`, `units`, `current`) or TS will fail; add the reading to `Snapshot` and `readSnapshot` in `server/read.ts`; add a row in `storeSamples`; add a test in `tests/read.test.ts` and `tests/server.test.ts`.
- **New snapshot field**: `Snapshot` in `manifest.ts`; compute in `readSnapshot`; update `fixtures/tile.json` and the `readSnapshot` expectation in `tests/read.test.ts`; show it in `Tile.svelte` or `Detail.svelte`.
- **New job**: add entry to `manifest.jobs` (name, intervalSec, mode, per), implement under `jobs:` in `createServer`; test via `run('<name>')`.
- **New route**: `r.get('<path>', { level: 'view', query: Zod }, handler)` inside `routes(r, host)`; a `view`-level route must not write. Test with `m.router.call('GET', path, {level, query})`.
- **Change retention or tier**: edit `tierFor`, the `compact` `DELETE` cutoffs and `TIER_WIDTH`, plus the `compact` tests in `tests/server.test.ts`.
