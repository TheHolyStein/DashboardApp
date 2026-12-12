# NAS (`modules/nas`, id `nas`)

Read-only storage health, volume usage, disk status and temperature of a Synology NAS, polled over the DSM Web API. SNMP adapter written but not wired in.

## Files

| Path (rel. `modules/nas/`) | Role |
|---|---|
| `manifest.ts` | `defineManifest` (id, tile sizes, jobs, events, secrets), `config` zod schema, `settings` (empty) |
| `server/index.ts` | `defineServer`: jobs, routes, `poll`/`apply`/`onUnreachable`, adapter session cache |
| `server/adapter.ts` | Types: `NasReading`, `NasAdapter`, `Health`, `SetupHint`, `Snapshot` |
| `server/dsm.ts` | `createDsmAdapter`, `mapReading`, `parseUptime`; DSM login/call/retry |
| `server/snmp.ts` | `createSnmpAdapter(snmp: HostSnmp)`, `mapSnmp`; local `HostSnmp` copy, unused |
| `server/health.ts` | `overall`, `isBadDisk`, `toSnapshot`, `Online` type |
| `server/samples.ts` | `MIGRATION` (m_nas_samples), `record`, `compact`, `tierFor`, `history` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | Tile: badge, usage meter, temp; disks/free space at `size.h >= 2` |
| `client/Detail.svelte` | Detail: system info, volume charts with range buttons, disk table |
| `client/DiskRow.svelte` | One `<tr>` of the disk table |
| `client/format.ts` | `TOKEN`, `statusLabel`, `hintLabel`, `formatBytes/Temp/Pct/Uptime` |
| `tests/` | 7 files: `dsm`, `health`, `samples`, `snmp` (server, Vitest); `client` (Svelte testing-library); `server` (contract suite); `helpers` |
| `fixtures/` | DSM and SNMP sample responses + `tile.json`/`detail.json`; unverified against a real device (see `fixtures/README.md`) |
| `CONTRACT-REQUEST.md` | Proposed `host.snmp` and TLS-pinning additions; secrets-write question |
| `README.md` | User-facing setup (DSM account, config, certificates) |
| `package.json`, `tsconfig.json`, `vitest.config.ts`, `env.d.ts` | Package scaffold; `moduleVitestConfig()`; `*.svelte` module declaration |

## Interfaces

**Manifest** (`manifest.ts`): `id: 'nas'`, `scope: 'shared'`, `multiInstance: false`, `levels: ['view']`, `icon: 'nas'`, tile default `{w:3,h:2}` min `{w:2,h:1}` max `{w:6,h:6}`, `outbound: [{ kind: 'lanDevice' }]`, `subscribes: []`.

**Config** (`config`, admin form; keys):
- `adapter`: `'dsm' | 'snmp'` (default `dsm`)
- `address`: host name or IP, regex `HOST_NAME`, max 253, may be `''`
- `lanHosts`: `string[]` max 1, derived (`[address]` when set); hidden in admin form, overwritten on parse
- `port`: int 1..65535, default 5001
- `https`: bool, default true
- `allowSelfSigned`: bool, default false (not supported; see Invariants)
- `account`: read-only DSM user, max 64
- `createTodoOnFailure`: bool, default true

**Secrets** (`host.secrets`): `password` (DSM), `community` (SNMP). Never in config, snapshot, reading, log or response.

**Jobs** (`mode: 'always'`, `per: 'module'`):
| name | interval | does |
|---|---|---|
| `health` | 300 s | `poll(withSamples=false)` |
| `usage` | 900 s | `poll(withSamples=true)`; writes samples |
| `compact` | 3600 s | `compact(host.store.db, now)` |

**HTTP routes** (module-relative, all `level: 'view'`):
- `GET /detail` → `NasReading` (last stored reading). `not_found` if no reading yet.
- `GET /history` (query `series`, `from`, `to`) → `{ series, points: [t_ms, value][] }`. `series` min 1 max 64. `from` default `to - 24h`; `to` default now. `invalid` if `from > to`. Max 600 points (slice-averaged).

**Bus events published** (`host.bus.publish`):
- `nas.health.changed` `{ status: Health, detail: string }`: only on status transition.
- `todo.create.request` `{ sourceKey: 'nas:disk:<id>:replace', list: 'deadline', title: 'Replace NAS disk <name>', due: null, assigneeId: null, icon: null, url: null, ownerId: null }`: when a disk becomes `failing`/`failed` (was not before) and `createTodoOnFailure`.
- `device.offline` `{ kind: 'nas', id: 'nas', name: 'NAS' }`: once, after 3 consecutive failed reads.

**Notifications** (`host.notify`, `dedupeKey: 'nas-health'`): on status change. `ok` → info "NAS is healthy again"; `degraded` → warn "NAS is degraded"; `failed` → critical "NAS has failed". Body = `detail`.

**Store keys** (`host.store`): `reading` (NasReading), `snapshot` (Snapshot), `status` (Health), `disks` (`Record<diskId, status>`), `offline` (bool).

**DB table** (migration id 1, `MIGRATION`): `m_nas_samples(series TEXT, res INTEGER default 0, t INTEGER, v REAL, PK(series,res,t))`, index `m_nas_samples_t(res,t)`. `res` 0 = raw, 60 = minute avg, 3600 = hour avg.
Series names: `used:<volumeId>` (bytes), `temp:system`, `temp:<diskId>` (°C).

**Snapshot** (`server/adapter.ts`, pushed via `createSnapshotPusher`):
- setup: `{ needsSetup: true, hint: SetupHint }`; `SetupHint = 'host' | 'account' | 'password' | 'selfSigned' | 'snmpPending'`
- ok: `{ online, status: Health, detail, usedPct, freeBytes, tempC|null, disks: [{name, status}] }`
- offline: last snapshot with `online: false`, `status` from last. `status: 'failed'` if no prior snapshot (`OFFLINE_DEFAULT`).

**NasReading** (`server/adapter.ts`): `{ model, dsmVersion, uptimeSec, tempC|null, volumes[{id,name,status,usedBytes,totalBytes,raid}], disks[{id,name,model,status,smart,tempC|null,badSectors|null}] }`.
Enums: `VolumeStatus = normal|degraded|crashed|unknown`; `DiskStatus = normal|warning|failing|failed|unknown`; `Health = ok|degraded|failed`.

**Client exports**: default `defineClient({ manifest, Tile, Detail })` from `client/index.ts`. Tile props `TileProps<Snapshot>` (`data,size,isOwner,t,locale,stale`). Detail props `DetailProps<Snapshot>` (`data,updatedAt,isOwner,t,api,locale,timeZone,close`); Detail calls `api.get('/detail')` and `api.get('/history', {series,from,to})`.

**i18n keys** (`t(key, fallback)`): `m.nas.status.<ok|degraded|failed|normal|warning|failing|crashed|unknown>`, `m.nas.notSetUp`, `m.nas.hint.{host,account,password,selfSigned,snmp}`, `m.nas.offline`, `m.nas.usage`, `m.nas.used`, `m.nas.free`, `m.nas.loading`, `m.nas.system`, `m.nas.model`, `m.nas.dsm`, `m.nas.uptime`, `m.nas.temperature`, `m.nas.volumes`, `m.nas.range`, `m.nas.range.{24h,7d,30d}`, `m.nas.raid`, `m.nas.chartUsed`, `m.nas.disks`, `m.nas.disk`, `m.nas.state`, `m.nas.smart`, `m.nas.badSectors`, `m.nas.noReading`, `m.nas.close`.

**Theme tokens used**: `--db-ok`, `--db-warn`, `--db-crit`, `--db-fg`, `--db-muted`, `--db-border`, `--db-accent`, `--db-surface-2`.

**Chart**: `@dash/ui` `Chart kind="area"` in Detail, one per volume, `unit=" GB"`, values divided by 1e8 then /10 (GB, one decimal).

## Flow

1. Job `health` or `usage` → `poll(host, signal, withSamples)`.
2. `readConfig`: `configSchema.safeParse(host.config())`; on failure falls back to `configSchema.parse({})`.
3. `hintFor`: snmp → `snmpPending`; no address → `host`; `allowSelfSigned` → `selfSigned`; `account===''` → `account`; no `password` secret → `password`. Any hint: reset `failures`, clear offline, push `{needsSetup, hint}`, return.
4. Adapter: recreated when key `[address, port, https, account]` changes (drops sid and API map). `adapter.read` → `allowSelfSigned` throws; else `call(SYNO.Storage.CGI.Storage, load_info)` + `call(SYNO.Core.System, info)` → `mapReading`.
5. Error (not abort): `onUnreachable` → `failures++`; at ≥3 push offline snapshot, publish `device.offline` once (guarded by `offline` store key); rethrow as `DashError('upstream')`.
6. Success: `failures=0` → `apply`: `toSnapshot` → store `reading` + `snapshot` → push → compare with stored `status`; on change publish `nas.health.changed` + notify + store `status`.
7. Disks: for each disk, if bad now and not bad before (`known[id] ?? 'normal'`) and `createTodoOnFailure` → publish `todo.create.request`. Store `disks` if changed.
8. `clearOffline` (store `offline=false`). If `withSamples` → `record(db, now, rows)` in one transaction.
9. Job `compact` (hourly): rolls raw → minute → hour, then deletes past retention.
10. Detail: `GET /detail` returns stored `reading` (no credentials). `GET /history` → `tierFor` → `history()`.

DSM call sequence: `POST <base>/webapi/query.cgi` (`SYNO.API.Info`, once per adapter instance, cached) → `POST <path>` for `SYNO.API.Auth` login (`format=sid`, `session=Dashboard`) → data calls with `_sid`.

## Invariants / gotchas

- **Credentials**: password only in POST form body (`application/x-www-form-urlencoded`), never in URL. sid lives in adapter closure only. Login error messages carry code, not password.
- **Host rule**: every `host.http.fetch` uses `rule: 'lanDevice'`; the URL host is `cfg.address`, which is also `lanHosts[0]`. `timeoutMs: 15000`.
- **Session retry**: error codes `106, 107, 119` (`SESSION_ERRORS`) → drop `sid`, login once, retry once. Second failure is `upstream`, never a loop.
- **TLS**: `allowSelfSigned: true` is refused (`invalid` / hint `selfSigned`). Never disable verification; the host has no pin option yet (CONTRACT-REQUEST §2).
- **API versions**: `KNOWN_VERSION` = Auth 6, Storage.CGI.Storage 1, Core.System 3; uses `min(maxVersion, known)`; error if below `minVersion`.
- **Disk status**: own status wins for `failed`/`failing`; otherwise SMART `failing`/`warning` overrides; `crashed` maps to `failed`. Overall health: any `crashed` volume or `failed` disk → `failed`; `degraded` volume or `warning`/`failing` disk → `degraded`.
- **Todo** `sourceKey` must stay stable (`nas:disk:<id>:replace`) so the todo module dedupes. It fires only on transition into bad.
- **Offline**: `device.offline` published once per outage; `offline` flag reset by any successful apply or setup hint.
- **Failure counter** is closure state; `setup()` resets `pusher`, `adapter`, `adapterKey`, `failures`.
- **Samples**: only `usage` job writes (`withSamples=true`). `record` skips non-finite values. Rows in `compact` use inlined bucket width constants (a bound JS number makes `t / ?` fractional in SQLite).
- **Compaction** cut-offs are bucket-aligned; `compact` is idempotent. Retention: raw 24 h, minute 30 d, hour 365 d. Long downtime still rolls up everything not yet rolled.
- **`tierFor`**: age or range > 30 d → hour tier; > 24 h → minute tier; else raw. Returned points capped at 600.
- **Time**: uses `host.now()` (never `Date.now()`) in server logic. `DAY_MS` constant only. Detail uses `Date.parse(updatedAt)` for history `to`.
- **Units**: DSM bytes and SNMP HOST-RESOURCES `allocation unit × used/size`. `formatBytes` uses decimal units (1e9, 1e12). Synology SNMP `raid` is always `'unknown'` (no RAID level in MIB); `smart` is `'n/a'`, `badSectors` `null`.
- **Read-only**: no write routes; the Detail has no edit controls (tested).
- **Snapshot** is built only by `toSnapshot`; tests assert no password in snapshot, detail or logs.
- **Tile** shows extra rows only when `size.h >= 2`. Badge is `failed` when offline.
- **Fixtures** are not recorded from a real NAS; field names are from public DSM docs. Update `fixtures/` and the exact-mapping test together when a real device is available.

## Tests

- Run: `pnpm --filter @dash/module-nas test` (Vitest, `moduleVitestConfig()`); typecheck `pnpm --filter @dash/module-nas typecheck`.
- `tests/helpers.ts`: `setup({ config?, password?, now?, respond?, storage? })` → `{ host, job(name, signal?), logs, calls }` using `createMockHostWithSetup` from `@dash/module-kit/testing`. `respondDsm(host, { storage?, errors119? })` mocks `host.http.fetch` by URL (`auth.cgi`, `entry.cgi`) and `api` form param. `NOW = 2026-11-21T12:00:00Z`, `HOST = 192.168.1.20`, `PASSWORD = 'hunter2-NAS-pw'`. `nasConfig(over)`.
- `loadFixture(dir, name)` from module-kit testing reads `fixtures/<name>.json`.
- `dsm.test.ts`: fixture→NasReading mapping, password only in body, 119 retry, double 119, rejected login message, API version choice, allowSelfSigned refusal.
- `health.test.ts`: overall rules, job pushes, status event once, failed disk notify, todo sourceKey, createTodoOnFailure off, offline after 3 failures, needsSetup, password absent from snapshot/detail/logs, history from>to, session reuse vs reset, setup resets counters.
- `samples.test.ts`: compaction after 25 h gap and >30 d gap; config `address`→`lanHosts`; address validation; adapter requests configured host.
- `snmp.test.ts`: `snmp-walk.json` → NasReading; lanDevice rule; requires address and community.
- `client.test.ts`: tile badge tokens, meter role, setup hint for admin vs member; detail loads reading, lists volumes and disks, no edit controls.
- `server.test.ts`: `runServerContractSuite(server, { moduleDir })` from module-kit (shared contract checks).

## Extend here

- **New DSM API field**: add to `mapReading` in `server/dsm.ts`; extend `NasReading` in `server/adapter.ts`; update `fixtures/dsm-*.json` and the exact-mapping test in `tests/dsm.test.ts`; if shown, update `client/Detail.svelte` or `DiskRow.svelte`; add i18n key `m.nas.*`.
- **New DSM API call**: add name to `KNOWN_VERSION` (and `ApiName` derives from it); call via `call(host, cfg, 'SYNO.X', 'method', extra)`; add fixture and mock branch in `tests/helpers.ts` `respondDsm`.
- **New disk or volume status value**: update `DiskStatus`/`VolumeStatus` in `adapter.ts`, mappers in `dsm.ts`/`snmp.ts`, `overall`/`isBadDisk` in `health.ts`, `TOKEN`/`statusLabel` keys in `format.ts`, plus i18n key.
- **New sampled series**: push rows in `apply` (`server/index.ts`) inside the `withSamples` block; series name prefix convention `<kind>:<id>`; readable via `GET /history?series=`.
- **Enable SNMP**: needs `host.snmp` in `packages/contract` (orchestrator, see CONTRACT-REQUEST §1). Then: pass real `host.snmp` into `createSnmpAdapter` in `server/index.ts` (currently `hintFor` returns `snmpPending` before any adapter is created); reuse `lanDevice` (no `lanSnmp` outbound kind exists in the contract); remove the local `HostSnmp` copy in `server/snmp.ts`; update `tests/snmp.test.ts`.
- **Enable self-signed**: needs TLS pin options in `host.http` (CONTRACT-REQUEST §2). Then remove the `allowSelfSigned` refusals in `hintFor` and `adapter.read`; keep the hint string for the UI until it works.
- **New route**: add in `routes(r, host)` in `server/index.ts` with an explicit `level` (`view` or `edit`), zod `query`/body schema, and `DashError` codes; a `GET` reading must not return credentials. Run the contract suite.
- **New job**: add to `manifest.ts` `jobs` array and `jobs` map in `server/index.ts`; `per: 'module'`.
- **Change retention or tier rules**: constants `RAW_KEEP_MS`, `MINUTE_KEEP_MS`, `HOUR_KEEP_MS`, `MAX_POINTS` and `tierFor` in `server/samples.ts`; test in `tests/samples.test.ts`.
- **New admin config field**: add to `config` in `manifest.ts` with `.meta({ label, help })`; keep secrets out (use `host.secrets`, declared in `manifest.secrets`).
- **Run after edits**: `pnpm --filter @dash/module-nas test && pnpm --filter @dash/module-nas typecheck`, then root `pnpm check`.
