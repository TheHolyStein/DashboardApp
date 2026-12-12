# weather

Current weather, 48 h chart, 7-day outlook, next rain, pollen per type, European AQI for a place (Open-Meteo, no key). Shared scope, multi-instance, `levels: ['view']` only. Area root: `modules/weather/`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile sizes, jobs, events, outbound hosts; zod `settings`/`config`; `Snapshot`, `DetailData`, `Condition`, `PollenType`, `POLLEN_TYPES` |
| `package.json` | `@dash/module-weather`; deps contract, module-kit, ui, zod; scripts `test` (vitest run), `typecheck` |
| `env.d.ts` | `*.svelte` module declaration |
| `tsconfig.json`, `vitest.config.ts` | extends base; `moduleVitestConfig()` from module-kit |
| `README.md` | human reference (config, routes, upstream param table, rules) |
| `server/index.ts` | `defineServer`: setup, onInstanceChange, jobs `forecast`/`sun`, routes `/geocode`, `/detail` |
| `server/openmeteo.ts` | URLs, `*_CURRENT/HOURLY/DAILY` param constants, zod response schemas, `get()` over `host.http`, `fetchForecast/fetchAir/fetchGeocode` |
| `server/map.ts` | `WMO_TABLE`, pollen/AQI thresholds, `mapSnapshot`, `weatherEvent`, `mapDetail`, `pollenByDay`, `nextPrecip` |
| `server/sun.ts` | NOAA solar equations: `sunAltitudeDeg`, `isDayAt`, `sunTimes`, `HORIZON_DEG` (-0.833) |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail, Settings })` |
| `client/Tile.svelte` | tile view; size-gated sections (`size.h >= 2` roomy) |
| `client/Detail.svelte` | detail pane: current, 2 `Chart`s, 7-day list, pollen table, air, sun |
| `client/Settings.svelte` | place search (`api.get('/geocode')`), home fallback, show toggles, pollen type toggles |
| `client/ConditionIcon.svelte` | inline SVG line icon per `Condition` |
| `client/PollenBar.svelte` | five-segment level bar, `aria-label` supplied by caller |
| `client/format.ts` | unit conversion (`cToF`, `kphToMph`, `mmToIn`), `Intl` formatters, `m.weather.*` label maps |
| `fixtures/forecast.json`, `air.json`, `geocode.json` | recorded Open-Meteo responses, Berlin (`air.json` off season, pollen all 0) |
| `fixtures/tile.json`, `detail.json` | snapshot and detail samples for client tests |
| `tests/helpers.ts` | `setup()`, `job()`, `instance()`, `respondOk()`, `BERLIN`, `PARIS`, `NOW` |
| `tests/map.test.ts` | describe `mapping` (pollen/AQI/WMO boundaries, nextPrecip, detail) and `sun position` |
| `tests/server.test.ts` | forecast and sun job behaviour, dedupe, upstream failure paths |
| `tests/routes.test.ts` | `GET /geocode`, `GET /detail` (validation, 404s, 502) |
| `tests/client.test.ts` | Tile, Detail, Settings component tests |

## Interfaces

Manifest (`manifest.ts`): `id: 'weather'`, `scope: 'shared'`, `multiInstance: true`, `tile: { default 3x2, min 2x1, max 6x4, staleAfterSec 5400 }`, `levels: ['view']`, `publishes: ['weather.updated','time.sun']`, `subscribes: []`, outbound hosts `api.open-meteo.com`, `air-quality-api.open-meteo.com`, `geocoding-api.open-meteo.com`.

Instance settings (`settings`): `location` place|null (default null = home); `show: { pollen, air, uv }` bools default true; `pollenTypes` subset of `alder,birch,grass,mugwort,olive,ragweed` (default all).
Place: `{ name: 1-80 trimmed, lat -90..90, lon -180..180 }`.

Module config (`config`, admin): `home?` Place (label "Home location"); `units` `'metric'|'imperial'` default metric (label "Units").

Routes (all `level: 'view'`):
- `GET /geocode` (query `q`, 2-80 chars, no control chars; else 422) → `GeoPlace[]` `{ name, lat, lon, detail }`, max 5. Upstream failure → 502 (`DashError('upstream')`).
- `GET /detail` (`instance: 'required'`, header `x-dash-instance`) → `DetailData`. 404 `not_found` when no instance, not visible to caller, or no place. Upstream failure → 502.

Snapshot (`Snapshot` = `{needsSetup: true}` | `Forecast`):
- `Forecast`: `place, units, now{tempC,feelsC,condition,windKph,humidity}, nextPrecip{at,mm}|null, today{minC,maxC,uvMax|null,sunrise,sunset}, pollen[{type,level}], air{aqi,band}|null`. Times UTC ISO; values metric.

`DetailData`: `place, hourly[{t(epoch ms),tempC,precipMm,windKph}] (<=48), daily[{date,condition,minC,maxC,precipMm,uvMax,sunrise,sunset}] (7), pollen{dates[], types[{type,levels[]}]}, air{aqi,band,components{pm10,pm25,no2,o3,so2}}|null`.

Events:
- `weather.updated` (home only) `{ condition, tempC, nextPrecip, pollenMax: number|null, aqi: number|null }`.
- `time.sun` `{ sunrise: ISO, sunset: ISO, isDay: boolean }`.

Jobs:
- `forecast`: 1800 s, `mode: 'whenViewed'`, `per: 'instance'`.
- `sun`: 900 s, `mode: 'always'`, `per: 'module'`.

Store/secrets: no stored data, no secrets. In-memory only: `state.pusher` (snapshot pusher), `state.sun`, `state.lastEvent` (JSON), `state.air: Map<spotKey, Air>` (cleared at 50 entries).

Client exports: default `defineClient` object; `Tile`, `Detail`, `Settings` (+ internal `ConditionIcon`, `PollenBar`). Chart from `@dash/ui` (`kind="line"|"bar"`, `series: [{label, points:[t,v][]}]`).

i18n keys (`t(key, fallback)`): prefix `m.weather.` with families `condition.<cond>`, `level.<0-5>`, `band.<band>`, `pollen.<type>`, and plain keys `setup`, `notSetUp`, `loading`, `high`, `low`, `uv`, `rainFrom`, `dry`, `pollen`, `aqi`, `next48`, `week`, `feels`, `wind`, `humidity`, `sunrise`, `sunset`, `uvMax`, `noData`, `noPollen`, `loadFailed`, `queryShort`, `searchFailed`, `noMatch`, `searchButton`, `search`, `useHome`, `location`, `home`, `show`, `pollenTypes`, `airQuality`, `temperature`, `precipitation`, `chartTemp`, `chartRain`, `type`, `sun`.

## Flow

1. Forecast job (per instance, when viewed): `resolve()` reads `host.config()` and `instance.settings`; `place = settings.location ?? config.home`. No place → push `{needsSetup:true}`, stop.
2. `isHome` = location null, or same rounded spot as `config.home`.
3. `loadWeather`: `fetchForecast` and (if `show.pollen || show.air || isHome`) `loadAir` in parallel. Air failure: log warn, use last air for the spot or null.
4. `mapSnapshot(input)` → `pusher.push(instance.id, snap)`.
5. If `isHome`: `weatherEvent(input)` (full data, ignores `show`) → `publish('weather.updated')` only if JSON differs from `state.lastEvent`.
6. Sun job: `readConfig` → no home, return. Else `isDayAt(home, host.now())`; skip if same `isDay` and spot as `state.sun`; else `sunTimes` → `publish('time.sun')`.
7. Detail pane: on mount and each `updatedAt` change, `GET /detail` with instance header. Server: `resolve` → `loadWeather(pollen||air)` → `mapDetail`. Failure sets local `failed` flag.
8. Settings search: `GET /geocode` (query `q`) → pick → `onChange({location:{name,lat,lon}})`.

## Invariants / gotchas

- Store and transport metric only. Conversion happens only in `client/format.ts`. Snapshot `units` = admin config at last fetch. `DetailData` has no `units`; Detail reads them from the snapshot.
- Coordinates rounded to 0.01 deg (`coord()`) in URLs and in `spotKey`/`samePlace`; instances on one spot share one `host.http` cache entry. TTL: forecast/air 1500 s (`TTL_SEC`), geocode 3600 s. Timeout 15 000 ms.
- Non-2xx or thrown `host.http` errors become `DashError('upstream')`; schema mismatch → `unexpected <what> response` upstream error.
- Air failure must never fail the forecast (only forecast failure throws). Forecast failure keeps last snapshot (pusher not pushed).
- User text (geocode `q`) reaches the URL only via `URLSearchParams`.
- `/geocode` and `/detail` use `new AbortController().signal`, not the request signal (no cancel on client disconnect).
- Today = local day at place's `utc_offset_seconds` (`timezone=auto`). No matching daily entry → `forecast does not cover today` (upstream error).
- `nextPrecip`: first hour from `hourStart(now)` within 24 h with precipitation >= 0.2 mm.
- Pollen level per type = highest hourly value of the day. `pollenLevel` returns 0 below first limit, and level 0 rows ARE pushed (tile can show "None"). Pollen only exists for Europe; absent data → type omitted.
- Pollen scales: tree (alder, birch, olive) limits `[0,10,50,200,700]`; herb (grass, mugwort, ragweed) `[0,5,20,50,150]`; value > n-th limit means level >= n.
- AQI: `aqi <= 20 good, <=40 fair, <=60 moderate, <=80 poor`, else `very-poor`. `airSummary` rounds aqi.
- WMO codes outside table read as `cloudy`; detail daily missing code defaults to 3.
- `weatherEvent` ignores instance `show` so other modules see the same home data regardless of tile settings.
- `show.air=false` → `air: null` in snapshot; `show.uv=false` → `uvMax: null`; `show.pollen=false` → empty pollen (in snapshot and detail).
- Sun: day cut at local mean midnight (`lon/15` offset). Polar day/night: sunrise = sunset = solar noon. `isDay` uses refraction-corrected -0.833 deg.
- Pollen types are filtered by `pollenTypes`; `weatherEvent` uses all types.
- Tile: min size (h < 2) shows only icon and temperature. Settings "show pollen" hides the pollen types fieldset.
- Tile "not set up" text: owner at `level === 'edit'` sees "Open settings to set up", others "Not set up yet".
- Shared pages show owner's place name and weather to every viewer.

## Tests

- Run: `pnpm --filter @dash/module-weather test` (vitest run). Typecheck: `pnpm --filter @dash/module-weather typecheck`.
- No live network: `tests/helpers.ts` `setup({config?, instances?, now?, respond?})` builds `createMockHostWithSetup` (from `@dash/module-kit/testing`) with `NOW = 2026-11-21T23:50Z`, home `BERLIN`. `respondOk(host)` stubs URL substrings (`api.open-meteo.com/v1/forecast`, `air-quality-api.open-meteo.com`, `geocoding-api.open-meteo.com`) with `loadFixture`.
- `job(name, instance?)` calls `server.jobs[name]` directly. `instance(id, over)` parses settings through the schema.
- Client tests (`tests/client.test.ts`) render the Svelte components with fixtures `tile.json`, `detail.json`, and cover Settings search through `/geocode`.
- Sun tests compare against published sunrise/sunset within 3 minutes; polar cases covered.

## Extend here

- New show toggle: add to `settings.show` in `manifest.ts`; gate in `server/map.ts` (`mapSnapshot`/`mapDetail`); add checkbox in `client/Settings.svelte`; gate in `Tile.svelte`/`Detail.svelte`; i18n key; tests in `tests/map.test.ts` and `tests/client.test.ts`.
- New Open-Meteo variable: add to `FORECAST_*`/`AIR_*` constant in `server/openmeteo.ts` and to the zod schema; map in `server/map.ts`; update the README upstream table; refresh fixture; test in `tests/map.test.ts`.
- New pollen type: `POLLEN_TYPES` and `POLLEN_SCALE` in `manifest.ts`/`server/map.ts`, `AIR_HOURLY` and `airSchema` in `openmeteo.ts`, `POLLEN` label map in `client/format.ts`, fixture, tests.
- New WMO group: edit `WMO_TABLE` in `server/map.ts` (one place).
- New route: `r.get(path, { level: 'view', ... }, handler)` in `routes()` in `server/index.ts`; test in `tests/routes.test.ts`.
- New event: add to `publishes` in `manifest.ts`, publish via `host.bus.publish` with `EventPayload<'name'>` type in `server/index.ts`.
- New unit display: conversion function and formatter in `client/format.ts` only.
