# Network (`network`)

Is the internet up, how fast and how laggy is it, and what is on the home network. Shared module, one instance, edit level
for everything that changes state (naming devices, running a speed test).

## What it shows

- Tile: online/offline (with the time it began), latency, down/up rate, a 30-minute latency line, badge for unknown devices.
- Detail: range picker (1 h / 24 h / 7 d / 30 d / 1 y), latency, packet loss, throughput and DNS charts, outage list,
  device list (name an unknown device to make it known), speed-test history and "Run now" (edit).

## Data sources

- Latency and loss: an HTTPS HEAD to each probe target through `host.http` (3 s timeout), every 10 s. Any answer counts.
  Targets must be `1.1.1.1` or `9.9.9.9` (the manifest's outbound rules); others are ignored.
- Online/offline: `decideOnline` over the last outcomes: 3 consecutive failures flip offline, 2 consecutive successes flip
  online. Only a flip publishes `net.connectivity.changed`; outages go to `m_network_outages(start, end)`.
- Gateway: `/proc/net/route` gives the default-route interface and gateway; reachability is a TCP connect (80/443/53, a
  refusal also counts as up). DNS time: `dns.resolve(dnsName)`. Throughput: `/sys/class/net/<if>/statistics/{rx,tx}_bytes`
  between two probe runs (32-bit and 64-bit wrap handled). The gateway check is the only raw socket use in the server process
  (`server/sys.ts`, a reviewed lint exception); LAN scanning is done by the helper below.
- Speed test: downloads at most `maxMb` (capped at 20 MB, the host limit) from `speed.cloudflare.com`; the 6-hourly job runs only
  when `speedtest.enabled`; "Run now" needs `speedtest.enabled` too, at most once per 30 s.
- Devices: see below.

## Config keys (admin)

| key | default | meaning |
| --- | --- | --- |
| `gateway` | `''` | empty = auto-detect from the default route |
| `probeTargets` | `['1.1.1.1','9.9.9.9']` | subset of the two allowed hosts |
| `dnsName` | `example.com` | name resolved for the DNS series |
| `speedtest` | `{enabled:false,maxMb:25}` | scheduled speed test |
| `knownDevices` | `[]` | `{mac,name,icon}`; names given in the detail pane are stored in the module's own table and win over these |
| `alertUnknown` | `true` | publish `net.device.unknown` and notify (`warn`, dedupe per MAC) |
| `router` | `{kind:'none',host:''}` | `fritzbox` is reserved: the adapter is not implemented (no SNMP dependency); it reports unsupported |
| `lanHosts` | `[]` | what `host.http` `lanDevice` allows; derived from `router.host` when the config is parsed (do not edit) |

## Storage

`m_network_samples(series, tier, t, v)`: series `latency, loss, dns, rx, tx, gateway, speed_down`; tier 0 raw (24 h),
1 = 1-minute averages (30 days), 2 = 1-hour averages (365 days); the `compact` job (hourly) rolls up and deletes, inserts are
one transaction per job run. `GET /history` returns at most 600 points. `m_network_devices` (MAC-keyed),
`m_network_known` (names), `m_network_outages`.

## Device scan helper

`helper/netscan.ts` is a standalone script (Node built-ins only, no dependencies, never runs external programs) that
serves newline-delimited JSON on the unix socket `/run/dashboard/netscan.sock` (override with `NETSCAN_SOCKET`):

- `{"op":"arp"}` -> `{"devices":[{"ip","mac"}]}`: sends a one-byte UDP datagram to each address of the local /24 (at most
  once per 60 s), then reads `/proc/net/arp` (complete entries only).
- `{"op":"mdns","service":"_wled._tcp","timeoutMs":3000}` -> `{"hosts":[{"name","ip"}]}`: `service` must match
  `^_[a-z0-9-]+\._(tcp|udp)$`, `timeoutMs` is capped at 5000.
- anything else -> `{"error":"..."}`.

Installing (track E): Node 24 runs the TypeScript file as is, so there is no build step: copy `helper/netscan.ts` to the
install location and run `node netscan.ts` from a systemd unit (`pnpm --filter @dash/module-network helper` does the same in
the repo). If it is not running, the devices section reports `unavailable` and nothing else breaks.

The first scan after install only fills the table (otherwise every device already on the network would alert). Randomised
(locally administered) MACs alert at most once per day in total.

## OUI vendor list

`server/oui-data.ts` holds a representative static subset (about 140 prefixes of common home-network vendors), not the IEEE
registry. To use the full ~2000+ list, replace the `OUI_DATA` string with `PREFIX Vendor` lines generated from the IEEE `oui.txt`
(same format); no code changes.

## Files

- `manifest.ts`: id, tile sizes, jobs, events, outbound hosts, config schema, snapshot and API types.
- `server/`: `index.ts` (jobs, routes), `probe.ts`, `connectivity.ts`, `samples.ts`, `devices.ts`, `oui*.ts`, `netscan-client.ts`, `speedtest.ts`, `sys.ts` (local reads, injectable), `config.ts`.
- `client/`: `Tile`, `Detail`, `DeviceList`, `Outages`, `format.ts`.
- `helper/netscan.ts`: the scan helper. `tests/`: contract suites and logic tests; no live network.

Rules: import only `@dash/contract`, `@dash/module-kit`, `@dash/ui` and your own files; every visible string goes
through `t(key, fallback)`; every mutating element carries `data-edit`; time comes from `host.now()`.
