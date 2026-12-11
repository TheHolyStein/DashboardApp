# network

Internet state (online/offline, latency, loss, DNS, gateway, throughput, speed tests), outage log, and LAN device list with unknown-device alerts. Shared scope, single instance (`multiInstance: false`), levels `view`/`edit`.

## Files

Paths relative to `modules/network/`.

| path | role |
| --- | --- |
| `manifest.ts` | id, tile sizes, jobs, events, outbound rules, config zod schema, `Snapshot`/`HistoryResponse`/`DevicesResponse` types, `SERIES`, `PROBE_HOSTS`, `isPrivateIPv4` |
| `server/index.ts` | `createServer(sys)`: migrations, setup, 4 jobs, 6 routes; default export `createServer(realSys)` |
| `server/config.ts` | `readConfig(host, signal)`: parse `host.config()` with zod, fall back to defaults |
| `server/probe.ts` | `decideOnline`, default-route parse, counter wrap delta, `throughput`, `probeTarget`/`probeAll` (HTTPS HEAD via `host.http`) |
| `server/connectivity.ts` | `step()`: feeds one outcome into 3-entry tracker, returns flip |
| `server/samples.ts` | `m_network_samples` migration, `insertSamples`, `compact` (tiers), `history` (bucketed read) |
| `server/devices.ts` | `m_network_devices`/`m_network_known` migration, `applyScan` (upsert + alert), list/count/prune/name helpers |
| `server/speedtest.ts` | `runSpeedtest` (download via `host.http`, returns Mbit/s), `speedBytes` cap |
| `server/sys.ts` | `Sys` interface + `realSys` (fs read, TCP connect, DNS) + `nullSys`; injected for tests |
| `server/netscan-client.ts` | unix-socket NDJSON client for the helper: `createNetscan`, `missingNetscan`, `exchange` |
| `server/oui.ts` | `normalizeMac`, `vendorOf`, `isRandomMac` (locally administered bit) |
| `server/oui-data.ts` | `OUI_DATA` static string, about 140 `PREFIX Vendor` lines (not the IEEE list) |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | tile: state, latency, rates, 30-min sparkline, unknown-device badge |
| `client/Detail.svelte` | detail: range picker, 4 charts, outages, devices, speed-test chart and Run now |
| `client/DeviceList.svelte` | device table, inline naming form (edit + owner only) |
| `client/Outages.svelte` | outage list with durations |
| `client/format.ts` | Intl formatters (`formatMs`, `formatRate`, `formatPercent`, `formatDuration`, `formatDateTime`), `RANGES` |
| `helper/netscan.ts` | standalone root-free helper (Node built-ins only): ARP sweep + `/proc/net/arp`, mDNS PTR query; runs as a unix-socket server |
| `fixtures/tile.json` | `Snapshot` sample used by client contract suite |
| `tests/` | 7 vitest files: contract suites, logic, job, route, client, helper protocol (see Tests) |
| `README.md`, `package.json`, `tsconfig.json`, `vitest.config.ts`, `env.d.ts` | docs, deps (`zod`, `@dash/*`), TS config, `moduleVitestConfig()`, `*.svelte` decl |

## Interfaces

**Manifest**: `id` network; tile default 4x2, min 2x1, max 8x6; `settings: z.object({})`; `subscribes: []`.

**Publishes** (bus):
- `net.connectivity.changed` `{ online: boolean, since: string }`, only on a flip
- `net.device.unknown` `{ mac, ip, vendor: string|null }`

**Jobs** (`per: 'module'`, `mode: 'always'`):

| name | interval | notes |
| --- | --- | --- |
| `probe` | 10 s | probes, samples, flip, push snapshot |
| `devices` | 300 s | ARP scan via helper, upsert, alert |
| `speedtest` | 21600 s | timeout 60 s; no-op unless `speedtest.enabled` |
| `compact` | 3600 s | rollup + prune |

**Outbound** (`outbound`): `host 1.1.1.1`, `host 9.9.9.9`, `host speed.cloudflare.com`, `lanDevice`. Probe targets outside `PROBE_HOSTS` are dropped by `allowedTargets`.

**HTTP routes** (`routes`; errors are `DashError` codes):

| method path | level | body/query | returns | errors |
| --- | --- | --- | --- | --- |
| GET `/history` | view | query `series` (enum), `from`, `to` (int >= 0) | `{series, from, to, points: [t, v][]}` | validation |
| GET `/outages` | view | - | `Outage[]` `{start, end\|null}`, newest first, max 100 | - |
| GET `/devices` | view | - | `{available, devices: DeviceView[]}` | - |
| PUT `/devices/:mac` | edit | `{name: 1-60 chars, icon: <=40}` | `{mac, name, icon}` | `not_found` (bad MAC or unseen device) |
| DELETE `/devices/:mac` | edit | - | `undefined` | `not_found` (bad MAC) |
| POST `/speedtest` | edit | - | `{down, at}` | `conflict` 409 (disabled, running), `rate_limited` (<30 s since last attempt) |

**Store keys** (`host.store`): `conn` (`ConnState`), `devices.baselined` (bool), `devices.randomAlertAt` (epoch ms).

**Notify** (`host.notify`): level `warn`, `dedupeKey` `net.unknown.<mac>`, `titleKey` `m.network.notify.unknown`, `bodyKey` `m.network.notify.unknownBody`, vars `{vendor, mac, ip}`.

**Migrations**: `1` = `MIGRATION_SAMPLES` (`m_network_samples`, `m_network_outages`); `2` = `MIGRATION_DEVICES` (`m_network_devices`, `m_network_known`).

**Tables**:
- `m_network_samples(series, tier, t, v)` PK (series, tier, t); tier 0 raw, 1 minute avg, 2 hour avg
- `m_network_outages(id, start, "end")`
- `m_network_devices(mac PK, ip, first_seen, last_seen, vendor)`
- `m_network_known(mac PK, name, icon)`

**Snapshot** (`Snapshot`, pushed via `createSnapshotPusher` after probe, devices, device PUT/DELETE):
`{ online, since, latencyMs, lossPct, down, up, spark: [epochMs, ms][] (30 min, max 60), devices: {known, unknown} }`. `devices` counts MACs with `last_seen` within 15 min.

**Series** (`SERIES`): `latency, loss, dns, rx, tx, gateway, speed_down`.

**Config** (admin, `config` export, all optional with defaults):

| key | type / default |
| --- | --- |
| `gateway` | string, `''` = auto from default route; must be RFC 1918 IPv4 |
| `probeTargets` | string[] max 4, default `['1.1.1.1','9.9.9.9']` |
| `dnsName` | string, `example.com` |
| `speedtest` | `{enabled: false, maxMb: 25}`, maxMb 1-1000 |
| `knownDevices` | `{mac, name, icon}[]` max 500 |
| `alertUnknown` | bool, `true` |
| `router` | `{kind: 'none'|'fritzbox', host: ''}` |
| `lanHosts` | derived: `[router.host]` if router set, else `[]`; `check(z.overwrite)` |

**Secrets**: none.

**Client exports**: default `defineClient` from `client/index.ts`. Components `Tile` (`TileProps<Snapshot>`: data, size, t, locale, timeZone, stale) and `Detail` (`DetailProps<Snapshot>`: data, level, isOwner, api, t, locale, timeZone, updatedAt, close). Internal: `Outages`, `DeviceList` (props api, t, locale, timeZone, canEdit, updatedAt).

**Client API calls**: `GET /history` x6 series (`latency, loss, rx, tx, dns, speed_down`), `GET /outages`, `GET /devices`, `PUT /devices/:mac` `{name, icon: ''}`, `POST /speedtest`.

**i18n**: 48 distinct `m.network.*` keys used in client (prefix `m.network.`), plus notify keys above. `RANGES` keys `m.network.range.{1h,24h,7d,30d,1y}`.

**Helper protocol** (unix socket, default `/run/dashboard/netscan.sock`, env `NETSCAN_SOCKET`):
- `{"op":"arp"}` -> `{"devices":[{ip,mac}]}`
- `{"op":"mdns","service":"_x._tcp","timeoutMs"}` -> `{"hosts":[{name,ip}]}`
- other -> `{"error":...}`

## Flow

1. `probe` (10 s): read config, `probeAll` (HEAD per allowed target, 3 s timeout, any answer counts) -> `loss`, `latency` samples.
2. `dns` sample only if `sys.resolve(dnsName)` succeeds; latency = resolve duration.
3. Default route from `/proc/net/route`; gateway = `config.gateway || route.gateway`. Only RFC 1918 gateways are TCP-probed (80, 443, 53; refused counts as up) -> `gateway` sample.
4. Counters `/sys/class/net/<if>/statistics/{rx,tx}_bytes`; rates need two readings (`s.counters`) -> `rx`/`tx` samples (Mbit/s).
5. `step(conn, tracker, cycle.ok)`: tracker keeps last 3 outcomes (not persisted); `decideOnline` flips on 3 fails / 2 successes.
6. In one DB transaction: insert samples; on flip `recordFlip` (close open outage row or insert new one).
7. On flip: store `conn`, publish `net.connectivity.changed`. Then `pushSnapshot`.
8. `devices` (300 s): `sys.netscan.arp()`; `null` -> `helperAvailable=false`, job returns. Else `applyScan`: upsert all, first run only baselines (`devices.baselined`, only if scan non-empty), later runs publish `net.device.unknown` + notify for fresh unknown MACs; random MACs at most one alert per day total.
9. `speedtest`: if enabled and not running, `runSpeedtest` -> `speed_down` sample. `POST /speedtest` does the same, with 30 s cooldown and 409 on conflict.
10. `compact` (hourly): raw older than 24 h -> minute avg (tier 1); minute older than 30 d -> hour avg (tier 2); tier 2 older than 365 d deleted; `pruneDevices` removes unnamed devices unseen for 365 d.
11. Reads: `GET /history` -> `history()` picks bucket size `ceil(span / (600-2))` ms, averages, returns <=600 points.
12. Client: Detail reloads history when `updatedAt` crosses a new minute; Outages and DeviceList reload on every `updatedAt`.

## Invariants / gotchas

- Sockets: all outbound HTTP via `host.http`. Exception: `sys.tcpReach` (`realSys`) opens a raw TCP connect to the gateway (private IPv4 only, checked in `index.ts`). `README.md` says "No raw sockets in the server process"; that is inaccurate for this one path.
- `allowedTargets` filters probe targets to `PROBE_HOSTS`; other targets are silently dropped, not errors.
- `host.now()` only for time; `Date.now()` is used only in `helper/netscan.ts` (standalone, not module logic).
- `compact` SQL: divisors are `CAST(? AS INTEGER)`; without the cast SQLite integer division breaks bucketing.
- Compaction cut-offs are aligned to bucket size so a bucket is never split.
- Connectivity tracker is in-memory: a restart resets `history`/`streakStart`; `conn` is restored from store.
- Speedtest result capped at `HOST_MAX_BYTES` 20 MB regardless of `maxMb`.
- Probe HEAD response "too large" error still counts as a reachable path (`probeTarget`).
- Routes use a fresh `AbortController` (`routeConfig`), since no job signal exists.
- `alertUnknown` off: devices still upserted, no alert.
- `applyScan` ignores an empty first scan for baselining to avoid a flood of alerts on warm-up.
- Device PUT requires the MAC to already exist in `m_network_devices`; `m_network_known` wins over `config.knownDevices`.
- Random MAC detection: second-least-significant bit of first byte (`isRandomMac`).
- `fritzbox` router kind is accepted by the schema, no adapter code exists in the module.
- Helper: request line max 512 bytes; only `arp` and `mdns` ops; no unknown fields; `timeoutMs` clamped 100-5000; at most 4 concurrent mDNS scans; ARP sweep at most once per 60 s; server max 8 connections, 10 s idle timeout; socket umask 0o007.
- Helper has no imports from the repo, so it can be copied as a single file.

## Tests

Location `modules/network/tests/`; run `pnpm --filter @dash/module-network test` (vitest, `moduleVitestConfig`).

| file | kind |
| --- | --- |
| `server.test.ts` | `runServerContractSuite(createServer(nullSys))`; `viewWrites: []` |
| `client.test.ts` | `runClientContractSuite` (fixture `tile`) + Tile/Detail behavior (Svelte + testing-library) |
| `probe.test.ts` | `decideOnline`, route parse, throughput, probe job, gateway, config |
| `connectivity.test.ts` | flip logic, outage rows, speed test job and route |
| `devices.test.ts` | oui, scan/baseline/alert rules, device routes |
| `samples.test.ts` | compaction tiers, history bucketing, history route, compact job |
| `netscan-protocol.test.ts` | helper request parsing, ARP parse, /24 sweep, mDNS packet, socket lifecycle |
| `helpers.ts` | `fakeSys()` (route file, gateway/dns flags, scan result), `setup({sys, config, online})` returning `{host, sys, server, net, job, router}`; `T0` fixed time |

Notable helpers: `createMockHostWithSetup`, `createMockRouter`, `loadFixture` from `@dash/module-kit/testing`; `host.respond(<hostname>, {status, data})` for HTTP mocks. `net.up = false` makes probe targets fail. Time is fixed at `T0 = 2026-03-01T12:00Z`.

## Extend here

- **New series**: add to `SERIES` in `manifest.ts`; insert in `probe` job (`samples.push`); add to `WANTED` in `client/Detail.svelte` and a chart entry. Test in `samples.test.ts` and `probe.test.ts`.
- **New route**: add `r.get/put/...` in `server/index.ts` `routes`, pick level, body/query zod schema; if it mutates, call `pushSnapshot` when the snapshot changes. Client call in a component via `api.*`. Add to `client.test.ts` (noApi fallback) and server contract suite still runs.
- **New DB table**: append a migration object (`id: 3`) in `server/index.ts` `migrations`; name it `m_network_<name>`. Never edit `MIGRATION_*` strings already shipped.
- **New config key**: add to `config` zod object in `manifest.ts` with `.default()` and `.meta({label})`; read it via `readConfig`. Document in `README.md` config table.
- **New bus event**: add to `publishes` in `manifest.ts`, publish from the job; subscribers must be in another module (not this one).
- **Replace OUI table**: swap `OUI_DATA` contents in `server/oui-data.ts`; no code change.
- **New helper op**: edit `helper/netscan.ts` `parseRequest`, `Backend`, `handleLine`; extend `server/netscan-client.ts` and its zod reply schema; test in `netscan-protocol.test.ts`.
- **Test one area**: `pnpm --filter @dash/module-network test -- tests/probe.test.ts`.
