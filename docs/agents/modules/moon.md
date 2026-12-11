# Moon (`modules/moon`, id `moon`)

Moon phase, illumination, moonrise/moonset (UTC day), next full and new moon; optional coast tides (Open-Meteo Marine). Multi-instance, scope `shared`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile sizes, settings/config zod schemas, jobs, events, outbound host, exported types |
| `server/index.ts` | `defineServer`: setup, onInstanceChange, jobs `moon`/`tides`, route `/detail` |
| `server/moon.ts` | pure suncalc wrappers: phaseAt, phaseName, moonCore, moonInfo, monthPhases, nextPhase |
| `server/tides.ts` | marineUrl, fetchTides (host.http), extremes (parabolic), nextExtremes |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | tile view; 1x1 shows disc + phase name, 2x2+ adds lit %, next full, next tide |
| `client/Detail.svelte` | detail view: facts, month grid, tide SVG curve + extremes; loads `/detail` |
| `client/MoonDisc.svelte` | SVG disc, `phase`/`southern`/`label` props; empty label = decorative |
| `client/disc.ts` | `litPath(phase, southern)` SVG path geometry |
| `client/labels.ts` | phase fallbacks, `phaseLabel`, `tideKindLabel`, Intl formatters (time, day, %, height) |
| `fixtures/marine.json` | real Open-Meteo Marine response, Cuxhaven, 168 hourly points |
| `fixtures/tile.json` | snapshot produced from marine fixture |
| `tests/` (5 files + `helpers.ts`) | moon.test, tides.test, server.test, routes.test, client.test; helpers: `setup`, `instance`, `respondMarine`, `NOW` |
| `package.json`, `vitest.config.ts`, `tsconfig.json`, `env.d.ts`, `README.md` | package, `moduleVitestConfig()`, TS config, svelte module decl, docs |

## Interfaces

Manifest (`manifest.ts`):
- `settings` (instance): `showTides: boolean` default `false`; `tidePoint: { name: string(1..80), lat, lon } | null` default `null`.
- `config` (module, admin): `home?: { lat, lon }` (label "Home location"). Optional.
- Tile: default 2x2, min 1x1, max 6x4. `levels: ['view']`. `multiInstance: true`. `icon: 'moon'`.
- `publishes: ['moon.updated']`, `subscribes: []`.
- `outbound: [{ kind: 'host', host: 'marine-api.open-meteo.com' }]`.
- Types: `PhaseName` (new, waxing-crescent, first-quarter, waxing-gibbous, full, waning-gibbous, last-quarter, waning-crescent), `MoonBase`, `TideExtreme { at, kind: 'high'|'low', heightM }`, `DayPhase { date, phase, illumination, name }`, `Snapshot`, `DetailData`.

Jobs:
| name | schedule | mode | per |
|---|---|---|---|
| `moon` | 600 s | always | module |
| `tides` | 10800 s | whenViewed | instance |

Snapshot (`Snapshot` = MoonBase + extras), pushed per instance via `createSnapshotPusher`:
- `{ phase, illumination, name, rise, set, nextFull, nextNew, southern, tide }`
- `southern: boolean` = home lat < 0 (false without home).
- `tide: { place, next: TideExtreme[] } | null`; `null` unless `showTides` and point set. `next` = extremes at/after now, `[]` if no stored series for current point.
- `rise`/`set`: ISO or `null`; always `null` without home.

Route:
- `GET /detail`, level `view`, `instance: 'required'`. Returns `DetailData { moon: MoonBase, month: DayPhase[], tide: { place, series: [t, heightM][], extremes } | null }`.
- Errors: unknown/unauthorised instance is refused by router; handler also throws `DashError('not_found')` if `req.instance` is missing.
- `month`: every day of current UTC month, phase at 12:00 UTC.
- `tide`: non-null only when point set and stored series matches current lat/lon.

Bus:
- Publishes `moon.updated` payload `{ phase: number, illumination: number }`. Only when home set (see gotchas).
- Subscribes: none.

Store (`host.store`):
- key `tides:<instanceId>` → `{ lat, lon, series: [isoString, heightM][] }` (validated by `storedTides` zod schema).
- `setup` deletes keys with prefix `tides:` whose instance id is not live.
- `onInstanceChange('removed')` deletes the instance's key and `pusher.forget`.

Config reads: `host.config<unknown>()` parsed with `config` schema; invalid → `{}`.

Upstream: `host.http.fetch(url, { ttlSec: 10000, timeoutMs: 15000 })`. Errors: non-2xx, zod mismatch, <3 usable samples, or fetch failure → `DashError('upstream', ...)`.

Client exports: `Tile`, `Detail` (via `client/index.ts`). Detail props used: `data`, `api.get('/detail')`, `t`, `locale`, `timeZone`, `updatedAt`. Tile props: `data`, `size`, `t`, `locale`, `timeZone`.

i18n keys (`t(key, fallback)`):
- `m.moon.phase.<name>` (8 phase names)
- `m.moon.highTide`, `m.moon.lowTide`, `m.moon.lit`, `m.moon.nextFull`, `m.moon.nextNew`, `m.moon.rise`, `m.moon.set`
- `m.moon.loading`, `m.moon.failed`, `m.moon.noHome`, `m.moon.tides`, `m.moon.curve`, `m.moon.estimate`

Secrets: none.

## Flow

1. `moon` job (600 s): read config → `host.instances()` → for each instance `snapshotFor` → `pusher.push`. (Unchanged snapshots are not re-sent: pusher dedups.)
2. `moon` job: if no home, stop. Else `phaseAt(host.now())`; publish `moon.updated` if first run this boot or `circularDistance(phase, lastPhase) >= 0.01`.
3. `snapshotFor`: `at = host.now()`; `tidePointOf(settings)` (null unless `showTides`); `seriesFor` (store read, must match point lat/lon); tide = `{ place, next: nextExtremes(series, at) }`; base = `moonInfo(at, lat, lon)` or `moonCore` + null rise/set.
4. `tides` job (10800 s, only when viewed): no instance or no point → return. `fetchTides` → `host.store.set('tides:<id>', {lat, lon, series})` → `pushSnapshot` (re-reads config, pushes new snapshot).
5. `onInstanceChange` created/updated: `pushSnapshot` immediately with fresh `AbortController` signal.
6. `GET /detail`: config → point → `seriesFor` → `monthPhases(at)` + `baseOf(at, home)` + `extremes(series)` (full series, not just next).
7. Detail.svelte: `$effect` reruns `api.get('/detail')` when `updatedAt` changes; failure sets `failed` (not caught by boundary).

## Invariants / gotchas

- All time via `host.now()`. Rise/set are for the **UTC calendar day** (`getMoonTimes(..., 0)`), not viewer's local day. `null` = no rise/set that UTC day (or polar).
- `moon.updated` is NOT published without home. Reason (from README/code comment): module-kit server contract suite "job survives bad upstream" fails jobs that publish with empty config. Do not remove the `if (!home) return` gate without changing that suite.
- Without home: phase, illumination, next full/new still work; rise/set null; `southern` false.
- Tide point is per instance; series is keyed by instance id and invalidated by lat/lon mismatch (`seriesFor`). A moved point shows no extremes until next tides fetch.
- Tides are model estimates, not for navigation (shown in UI via `m.moon.estimate`). Keep the disclaimer.
- `tides` job fetch: the marine API is requested only when viewed and a point exists. Without point, no request.
- Marine coords rounded to 2 decimals (`coord`); request uses `timezone=GMT`, `timeformat=unixtime`, `forecast_days=7`.
- Null heights in marine data are dropped; missing data fewer than 3 samples = upstream error (keeps last snapshot).
- Phase names: within `WINDOW = 0.03` of 0/0.25/0.5/0.75 the name is the principal phase; otherwise crescent/gibbous by half.
- Phase in snapshot rounded to 4 decimals (`round4`). `illumination` too.
- `nextPhase` searches 40 days in hourly steps, then bisects 30 iterations to ms; throws if not found (should not happen).
- `extremes()` uses parabolic refinement; needs 3 samples; ties (`>=`/`<=`) can produce duplicate-ish extremes on flat plateaus.
- Settings and config parse failures fall back to defaults (no throw).
- Tile disc flips for `southern` via `litPath`; detail month symbols use `data?.southern`.
- Detail month grid: Monday-first; lead blanks computed in UTC.
- Client uses `Intl` with `timeZone` prop only; never browser defaults.
- Stored tide series and instance removal: must delete key on `removed` or stale data persists (setup also GCs).
- Tile 1x1 hides lit %, next full, and tide; only `roomy` (w>=2 and h>=2) shows them.

## Tests

- Location: `modules/moon/tests/`. Vitest via `moduleVitestConfig()` (`vitest.config.ts`).
- Run: `pnpm --filter @dash/module-moon test` (script: `vitest run`); typecheck: `pnpm --filter @dash/module-moon typecheck`.
- Helpers (`tests/helpers.ts`): `setup({ config?, instances?, now?, respond?, prepare? })` → `{ host, job }` via `createMockHostWithSetup`; `instance(id, over)`; `respondMarine(host)` (host responds for `marine-api.open-meteo.com` with `loadFixture(dir, 'marine')`); `NOW = 2026-11-28T06:00:00Z`; `BERLIN`, `CUXHAVEN` constants. Default config `{ home: BERLIN }`.
- Route tests use `createMockRouter(server, host).call('GET', '/detail', { level, instance })`.
- Client contract: `runClientContractSuite(client, { moduleDir, tileFixture: 'tile' })` from `@dash/module-kit/client`; geometry tests on `litPath`.
- Files: `moon.test.ts` (published full/new instants, phase-name windows, moonInfo), `tides.test.ts` (sine extremes within 10 min, marine URL/parse, nextExtremes), `server.test.ts` (jobs, dedup, events, store GC, failing upstream), `routes.test.ts` (/detail, cross-instance refusal), `client.test.ts`.

## Extend here

- **New setting on instance**: add field to `settings` in `manifest.ts` (use `.default`), read via `settingsOf` in `server/index.ts`, expose in snapshot if the Tile needs it (update `Snapshot`), add a test in `tests/server.test.ts`.
- **New snapshot field**: compute in `snapshotFor`, add to `Snapshot` type in `manifest.ts`, render in `client/Tile.svelte`; `pnpm --filter @dash/module-moon test` + `typecheck`.
- **New tile/detail string**: use `t('m.moon.<key>', 'English fallback')` in Svelte; add fallback constant in `client/labels.ts` if shared.
- **New phase-derived value**: add pure function in `server/moon.ts` (takes `Date`, no clock), test in `tests/moon.test.ts`.
- **New detail data**: extend `DetailData` in `manifest.ts`, the handler in `routes()` in `server/index.ts`, and `Detail.svelte`; add case to `tests/routes.test.ts`.
- **New outbound source**: add host to `outbound` in `manifest.ts` (module-kit enforces), request via `host.http.fetch` only; add fixture under `fixtures/` and a parse test in `tests/tides.test.ts`.
- **New job**: add to `jobs` in `defineServer`, and to `manifest.jobs`; keep `per`/`mode` consistent with existing; test via `job(name, instance)` helper.
- **New module-level event**: add to `publishes` in manifest; publish via `host.bus.publish`; note the home-location gate in `moon` job.
