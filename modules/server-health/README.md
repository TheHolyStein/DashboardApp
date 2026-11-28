# Server Health (`server-health`)

CPU, memory, temperature and disk of the machine the dashboard runs on, with history charts and warnings. Read-only (`view`); no settings or config; no outbound requests.

- Data: `/proc/stat`, `/proc/meminfo`, `/proc/uptime`, `/proc/loadavg`, `/sys/class/thermal/*/temp` (hottest zone; `null` when there is none), `fs.statfs` of the data directory (`DASH_DATA_DIR`, default `./.data`), newest file in `<dataDir>/backups`.
- Jobs: `sample` (30 s, only while viewed) pushes the snapshot and stores the four series; `watch` (5 min, always) notifies once per episode: disk > 85 %, temperature > 80 °C and memory > 90 % for 2 runs in a row, newest backup older than 48 h (only once `<dataDir>/backups` holds a file); `compact` (hourly) rolls every complete minute and hour up, then deletes past retention; `watch` also stores its readings.
- Storage: `m_server_health_samples(series, res, t, v)`; `res` 0 = raw (24 h), 1 = one-minute averages (30 d), 2 = one-hour averages (365 d).
- `GET /history?series=cpu|mem|temp|disk&from=<ms>&to=<ms>`: at most 600 points; the tier follows how far back `from` is.
- `server/read.ts` takes its sources (`procDir`, `sysDir`, `dataDir`, `statfs`, `rssBytes`) as a parameter, which is how tests run against `fixtures/`.
