# Performance baseline

The budgets come from `CLAUDE.md` and plan 09, task R4. The device numbers (Fujitsu Futro S7010) are still to be measured with the owner: see `release-checklist.md`. Until then this page holds only a dev-machine proxy.

## Dev-machine proxy (2026-12-12)

**These are not Futro numbers.** The machine is far faster than a Futro S7010, so CPU and latency here are optimistic. Memory is the more useful signal (same Node and same code), but V8 and SQLite cache sizes follow free RAM, so confirm it on the device.

Machine: AMD Ryzen 5 5600X (6 cores, 12 threads), 48 GB RAM, Linux, Node v24.22.3. Production build (`pnpm build`), `NODE_ENV=production`, server on 127.0.0.1, seeded with `tools/seed-demo.ts` (2 users, 24 modules, 500 events, 300 todos, 30 days of samples = 907,221 rows, recipes, a basket; no pantry items). Reproduce with `tools/perf/run-proxy.sh`.

| Metric | Budget | Measured | Result |
|---|---|---|---|
| Idle RSS, steady state (last 200 s of 300 s) | < 200 MB | 172.7 MB average, 174.0 MB max | pass |
| Idle RSS, whole 300 s window incl. start-up | < 200 MB | 186.7 MB average, 236 MB peak (first 90 s) | pass at rest, start-up peak above 200 MB |
| Idle CPU, steady state | < 2 % | 0.35 % average, 1.1 % max | pass |
| Idle CPU, whole window | < 2 % | 0.55 % average, 3.9 % peak at start-up | pass |
| RSS after the load test | < 250 MB (viewing) | 325.2 MB | miss (see notes) |
| `/api/pages`, 20 connections, 30 s | p99 < 150 ms | p50 5.4, p90 9.8, p99 14.1, max 39.6 ms; 95,645 requests, 3,188 req/s | pass |
| Load test errors | 0 | 0 | pass |
| Database size after seeding | < 150 MB | 53.5 MB after seeding, 59.3 MB (db + WAL) after the run | pass |
| Shell JS (8 files loaded by `index.html`) | < 150 KB gzip | 101.3 KB | pass |
| Chunk: pantry | < 60 KB gzip | 3.9 KB | pass |
| Chunk: recipes | < 60 KB gzip | 15.1 KB | pass |
| Chunk: basket | < 60 KB gzip | 5.5 KB | pass |
| Chunk: calendar | < 60 KB gzip | 15.8 KB | pass |

Not measured here: Lighthouse, interactive time on a phone, scene frame rate, disk writes per hour, the 15 min idle, and the resilience checks. They need the device or a phone and are in `release-checklist.md`.

Notes:

- RSS rose from 196 MB to 236 MB in the first 80 s, then fell to about 172 MB and stayed flat. The first minute of jobs (and the first garbage collection) is what the spec's "at rest" excludes, but on a 2 GB-class device with less free memory the peak may behave differently. Watch it on the Futro.
- RSS after 95,645 requests in 30 s was 325 MB. That is a synthetic load far above real use (one household), and the check is not part of the R4 "viewing" case, which uses a phone and a PC. Still, re-sample RSS a few minutes after load on the Futro to see whether the heap shrinks again; it was not re-sampled here because the script stops after the load step.
- The bundle script (`tools/perf/bundle.mjs`) counts the files `index.html` loads as the shell and assigns a module chunk by its i18n key prefix, because chunk file names are hashed `client-*.js`. There is no bundle-budget step in CI.
- The seed produces 907k sample rows for 30 days, which is the heaviest table by far; the database size is dominated by it.
