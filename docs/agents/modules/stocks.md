# Stocks (`modules/stocks`)

Share prices (Finnhub) with day change and sparkline; per-user price alerts (thresholds) that fire once and re-arm.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | Manifest, zod `config`/`settings`, types `Snapshot`, `HistoryData`, `SearchData`, `ThresholdRow`, `ThresholdsData`, `RANGES`, `SYMBOL_RE`, `symbol` |
| `server/index.ts` | `createStocksServer(deps)`: jobs, routes, `setup`, `onInstanceChange`; default export instance |
| `server/finnhub.ts` | `createFinnhub(limiter)`: Finnhub `QuoteProvider` (quote, candles, search), TTLs, zod parsing |
| `server/provider.ts` | `QuoteProvider`/`Limiter` types, `createLimiter`, `realSleep`, `MAX_PER_MINUTE`=30, `MIN_GAP_MS`=500 |
| `server/thresholds.ts` | `THRESHOLDS_SQL` (migration 1), `decide`, `applyPrices`, `thresholdsOf`, `symbolsWithThresholds` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | Tile: rows per symbol, worded signed change, sparkline (container query >= 14rem) |
| `client/Detail.svelte` | Detail: symbol list, range picker, `Chart` (line), symbol search, alert CRUD (owner + edit) |
| `fixtures/{quote,candles,search,tile}.json` | Canned Finnhub bodies and a tile snapshot |
| `tests/helpers.ts` | `setup()` (virtual-clock server + mock host, price map), `instance()`, `respondOk`, `KEY`, `dir` |
| `tests/finnhub.test.ts` | Jobs, limiter, request budget, settings schema, routes (server) |
| `tests/thresholds.test.ts` | `decide` truth table, alert fire/re-arm, watch job, route auth/validation |
| `tests/client.test.ts` | Tile and Detail component tests, client contract suite |
| `env.d.ts` | `*.svelte` module declaration |
| `README.md` | Human summary of the module |
| `package.json`, `tsconfig.json`, `vitest.config.ts` | Package scripts (`test`, `typecheck`), TS and Vitest config |

## Interfaces

Manifest (`manifest.ts`, `defineManifest`):
- `id` `stocks`, `scope` `user`, `multiInstance` true, `levels` `['view','edit']`, `icon` `stocks`, version `0.1.0`.
- `tile`: default `{w:3,h:2}`, min `{w:2,h:1}`, max `{w:6,h:6}`, `staleAfterSec` 3600.
- `outbound`: `[{kind:'host', host:'finnhub.io'}]`. `secrets`: `[{name:'apiKey', label:'Finnhub API key'}]`.
- `publishes`: `['stock.threshold']`. `subscribes`: `[]`.
- `config` (admin): `{ provider: 'finnhub' }` (only enum value).
- `settings` (per instance): `symbols` string[] 1..15, each `symbol` regex `^[A-Z0-9.\-:]{1,15}$`, default `['AAPL','MSFT']`; `showSparkline` bool default true.

Jobs (`server/index.ts`):
| name | intervalSec | mode | per | timeoutSec |
|---|---|---|---|---|
| `quotes` | 300 | `whenViewed` | module | 120 |
| `watch` | 900 | `always` | module | 120 |

HTTP routes (all via `r.get/put/delete`; level enforced by server):
| Method path | Level | Query/body | Returns |
|---|---|---|---|
| GET `/history` | view | `symbol`, `range` in `1d|1m|1y` | `HistoryData` `{symbol, range, points:[epoch ms, price][]}` |
| GET `/search` | view | `q` 1..40 chars (trimmed) | `SearchData` `{results:[{symbol,name}]}` (max 10) |
| GET `/thresholds` | edit | none | `ThresholdsData` `{thresholds: ThresholdRow[]}` scoped to `req.user.id` |
| PUT `/thresholds` | edit | body `{symbol, direction 'above'|'below', price >0 finite}` | `ThresholdsData`; upsert, sets `armed=1` |
| POST `/thresholds/remove` | edit | body `{symbol, direction}` | 204; the one the client uses |
| DELETE `/thresholds` | edit | query `symbol`, `direction` | 204 (returns undefined) |

Errors: `DashError('upstream', ...)` for no key / Finnhub failures; `DashError('conflict', 'at most 30 thresholds')` on PUT when user has 30 and key is new. Schema failures 422. Missing level 403.

Bus events:
- publishes `stock.threshold` payload `{ symbol, price, direction }` on each fire (not on re-arm).

Notifications (`host.notify`, fire only): `level:'info'`, `titleKey` `m.stocks.notify.above` | `m.stocks.notify.below`, `vars {symbol, line, price}`, `dedupeKey` `stocks:<userId>:<symbol>:<direction>:<line>`, `userIds:[owner]`.

DB (migration id 1, `THRESHOLDS_SQL`):
- `m_stocks_thresholds (user_id TEXT, symbol TEXT, direction TEXT CHECK in ('above','below'), price REAL, armed INTEGER DEFAULT 1, PK(user_id,symbol,direction)) WITHOUT ROWID`; index `m_stocks_thresholds_symbol(symbol)`.

Store keys (`host.store`): `cursor:quotes`, `cursor:watch` (number, rotation index into sorted symbol list).

Snapshot (`Snapshot`, pushed per instance): `{ needsSetup?: true, quotes: [{symbol, price, changePct, spark:[epoch ms, price][]}] }`. `changePct` is a fraction `(price-prevClose)/prevClose` (0 if prevClose 0).

Secrets: `apiKey` only (`host.secrets.get('apiKey')`), sent as header `X-Finnhub-Token`, never in URL.

Client exports (`client/index.ts`): default `defineClient({manifest, Tile, Detail})`; components `Tile` (props `TileProps<Snapshot,Settings>`), `Detail` (props `DetailProps<Snapshot,Settings>`; uses `api.get/put/post`, `level`, `isOwner`, `close`).

Detail API calls: `GET /history`, `GET /search`, `GET /thresholds` (only when `level==='edit' && isOwner`), `PUT /thresholds`, `POST /thresholds/remove`.

i18n keys (prefix `m.stocks.`): `up down flat loading needsSetup empty detail range range.1d range.1m range.1y loadFailed pick chart search find noResults searchFailed alerts symbol direction above below price save alertFailed remove fired close notify.above notify.below`.

Upstream (Finnhub, `finnhub.ts`): `GET /quote?symbol`, `GET /stock/candle?symbol&resolution&from&to`, `GET /search?q`. Base `https://finnhub.io/api/v1`.

## Flow

quotes job (`server/index.ts`):
1. No `apiKey` → push `{needsSetup:true, quotes:[]}` to every instance; return.
2. Build symbol union over instances' `settings.symbols` plus `symbolsWithThresholds`; sort. Sparkline set = symbols of instances with `showSparkline`.
3. `plan(host, signal, 'cursor:quotes', symbols, spark)`: start at stored cursor `% n`; take symbols while cost <= 50 (1 per quote, +1 when sparkline due: no `last` entry or `sparkAt` older than 30 min). Next cursor = `(start+taken)%n`.
4. `fetchAll`: per symbol `provider.quote`; if due, `provider.history(...,'1d')` thinned to 40 points. Result stored in in-memory `last` Map; errors logged, previous value kept.
5. `done(sym)` → `pushReady(false)`: pushes each instance whose symbols are no longer pending (skips empty quote lists).
6. `failIfNothingKnown`: all chosen failed and none ever known → throws `DashError('upstream')`.
7. `finally`: `applyPrices(host, pricesOf(all symbols))`, `pushReady(true)` (also after abort), `advance()` saves cursor (failure only logged).

watch job: no key → return; symbols with thresholds only; `plan` on `cursor:watch`; `fetchAll` with no sparkline; `applyPrices`; advance cursor.

applyPrices (`thresholds.ts`): for each row with a price: `decide` → `fire` (set armed=0 first, then publish + notify) or `rearm` (armed=1, silent).

PUT /thresholds: count check (only if new key) → upsert with `armed=1` → return list.

Startup/restart: `last` and `sparkAt` are in-memory; cold start has no quotes until a job runs.

## Invariants / gotchas

- The `last` Map (per server instance, inside `createStocksServer`) keeps last good price per symbol; `applyPrices` uses it even when the current run failed for that symbol (stale prices can fire alerts).
- Alert ordering: disarm DB row before publish/notify, so a crash loses an alert rather than repeating it.
- Re-arm requires price back across the line (`decide`): above fires at `price >= line`, re-arms at `< line`; below mirrors (`<=` fires, `>` re-arms).
- Never push an empty snapshot over good data: instances with no known quotes are skipped.
- Request budget: `MAX_REQUESTS_PER_RUN=50` (job timeout 120 s; limiter 30/min, 500 ms gap). First chosen symbol is always taken even if over budget.
- Sparkline cadence `SPARK_EVERY_MS` = 30 min, `1d` range only; `history` for `1d` fetches 5 days and keeps last 24 h.
- Finnhub answers unknown symbol with `c=0, pc=0` → treated as error.
- Finnhub responses are zod-validated; mismatch → `upstream` error (`finnhub: unexpected response`).
- API key only via `host.secrets`; header only. Do not log the key or put it in URLs or snapshots.
- Outbound: `host.http.fetch(url, {ttlSec, rule:'host'})`. Test mock intercepts `/quote` via `setup().prices`.
- Thresholds are per user: `req.user.id` scopes every query; `DELETE` ignores other users' rows.
- Max 15 symbols per instance, 30 thresholds per user.
- Time: uses `host.now()` (not `Date.now()`) for chart range and sparkline cadence; the limiter uses `performance.now()` by default, injected via `deps.now` in tests.
- `routes` uses a never-aborted `AbortController` signal for provider calls.
- Symbols are upper-cased in the Detail form before validation; the server validates with `symbol` regex.
- Tile shows only the first row when `size.h < 2`; the sparkline and word labels are hidden by container queries.
- Detail: a rejected `api.get` does not reach an error boundary; it is handled in-component (`chartFailed`, `searchFailed`, `thFailed`).
- Detail alert controls exist only when `level==='edit' && isOwner`; server also enforces `edit` level.
- `needKey()` guards `/history` and `/search`; without the key they return an upstream error.
- `changePct` is a fraction; UI formats it as percent (`signDisplay:'exceptZero'`).

## Tests

- Runner: Vitest via `moduleVitestConfig()` (`vitest.config.ts`). Run: `pnpm --filter @dash/module-stocks test` (or `pnpm --filter @dash/module-stocks test -- <file>`).
- `typecheck`: `pnpm --filter @dash/module-stocks typecheck`.
- `tests/helpers.ts#setup({key?, instances?, respond?})`: returns `{host, job(name), server, prices, sleeps, clock}`. Virtual clock: `sleep` advances time instantly. `key: null` skips secret. `prices` map overrides `/quote` per symbol.
- `tests/helpers.ts#instance(id, over, ownerId='u1')`, `respondOk(host)` (fixture rules for `/stock/candle`, `/search`, `/quote`), `KEY` = fake key, `dir`.
- `@dash/module-kit/testing`: `createMockHostWithSetup`, `createMockRouter`, `loadFixture`, `runServerContractSuite`. `@dash/module-kit/client`: `runClientContractSuite`.
- Coverage: `decide` truth table; fire-once and re-arm; watch job; route auth (403) and validation (422); quote mapping; key only in header; union fetch; partial failure; limiter spacing; request budget and cursor rotation; route answers.
- Client tests mount components with Svelte `mount`/`flushSync` and `@dash/ui` `identityT`.

## Extend here

- Add a setting: edit `settings` zod in `manifest.ts` (add `.default`, `.meta({label})`), read in `server/index.ts#settingsOf`, use in the Tile/Detail, add a test in `tests/finnhub.test.ts`.
- Add a provider: implement `QuoteProvider` in a new `server/<name>.ts`, switch `createStocksServer` `provider` default, extend `config.provider` enum in `manifest.ts`, add fixtures and tests modeled on `finnhub.test.ts`.
- Add a route: `routes(r)` in `server/index.ts`, set `level`, validate with `query`/`body` zod schemas, add a call in `Detail.svelte` via `api`, cover in `tests/thresholds.test.ts` with `createMockRouter`.
- Add a DB column or table: append migration `{id: 2, up: ...}` to `migrations` in `server/index.ts`; never edit `THRESHOLDS_SQL` (id 1). Use `m_stocks_` prefix.
- Add an alert kind: extend `decide`/`applyPrices` in `server/thresholds.ts`, update `Direction`/CHECK constraint via a new migration, keep disarm-before-publish order, add a `decide` test.
- Add UI strings: use `t('m.stocks.<key>', 'English fallback')` in `.svelte` files; keep keys listed above in sync.
- Change cadence or budget: `intervalSec` in `manifest.ts#jobs`; `MAX_REQUESTS_PER_RUN`, `SPARK_EVERY_MS`, `MAX_SPARK_POINTS` in `server/index.ts`; keep the upstream 30/min limit in mind (`provider.ts`).
