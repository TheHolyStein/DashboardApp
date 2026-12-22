# packages/* (contract, module-kit, ui) + docs/contract-changes

Shared platform packages: `@dash/contract` (types, zod schemas, validators), `@dash/module-kit` (module authoring helpers + contract test suites + mock host), `@dash/ui` (Svelte components, charts, theme scenes). Shared files: change only via the orchestrator.

Sections: [contract](#interfaces) (manifest, server, host, events, client) | [module-kit](#module-kit-runtime-dashmodule-kit) (runtime, testing, suites) | [ui](#dashui-exports) (components) | [gotchas](#invariants--gotchas) | [tests](#tests) | [extend](#extend-here). Task checklists: `recipes.md`.

## Files

| Path | Role |
|---|---|
| packages/contract/src/index.ts | Re-exports every contract file. `CONTRACT_VERSION = 5` lives in ids.ts |
| contract/src/ids.ts | CONTRACT_VERSION, context keys, ID_RE, Mode/Intensity/TileSize, GRID_COLUMNS=12, GRID_ROW_PX=80 |
| contract/src/manifest.ts | ModuleManifest, JobSpec, OutboundRule, validateManifest, SEMVER_RE, SECRET_NAME_RE |
| contract/src/server.ts | ModuleServer, ModuleRouter, RouteOptions/Request, JobContext, Migration, BinaryResponse |
| contract/src/host.ts | HostServices and sub-APIs (http, store, db, secrets, bus, notify) |
| contract/src/client.ts | ModuleClient, TileProps, DetailProps, SettingsProps, ModuleApi, Translate |
| contract/src/events.ts | `events` zod catalog, EventName, EventPayload, WeatherCondition, TodoList (day, week, month, deadline, shopping, chores) |
| contract/src/queries.ts | `queries` catalog (`dated.items`, `shopping.needs`, `pantry.stock`), `DatedItem`, `ShoppingNeed`, QueryName/Args/Result/Ctx/Answer |
| contract/src/errors.ts | ErrorCode, DashError, HTTP_STATUS |
| contract/src/api.ts | Core REST/SSE DTO zod schemas (User, Me, Page, Instance, Snapshot, Notification, StreamEvent, ErrorDto) |
| contract/src/secrets.ts | findSecretFields, isHiddenField, hiddenKeys (zod v4 schema walkers) |
| contract/src/theme.ts | ThemeManifest, validateTheme, ICON_KEYS, ThemeSeam, scene/clock/chart prop types |
| contract/src/tokens.ts | REQUIRED_TOKENS, CONTRAST_PAIRS |
| contract/test/ | vitest: events, theme, api, manifest; `types.test-d.ts` type tests |
| packages/module-kit/src/index.ts | Runtime entry (prod-safe): abortable, define, ids, snapshots |
| module-kit/src/define.ts | defineManifest/defineServer/defineClient/defineTheme |
| module-kit/src/food/ | `@dash/module-kit/food` entry: units, `parseIngredient`, `scale`, `guessCategory`, `normalizeName`, `mergeNeeds` |
| module-kit/src/snapshots.ts | createSnapshotPusher (dedupe host.push) |
| module-kit/src/ids.ts | newId (uuid v7) |
| module-kit/src/abortable.ts | abortable(signal, promise) |
| module-kit/src/testing.ts | `/testing` entry: mock-host, fixtures, suite-server |
| module-kit/src/mock-host.ts | createMockHost, createMockHostWithSetup, createMockRouter, applyMigrations |
| module-kit/src/fixtures.ts | loadFixture(moduleDir, name) |
| module-kit/src/suite-server.ts | runServerContractSuite / serverContractCases, migrationTargets |
| module-kit/src/suite-client.ts | `/client` entry: runClientContractSuite / clientContractCases (jsdom) |
| module-kit/src/suite-theme.ts | `/theme` entry: runThemeContractSuite, parseColour, contrastRatio, over, htmlCrossCheck, ThemeCaseSkipped |
| module-kit/src/scene-testing.ts | runSceneSuite, recordingContext (canvas recorder); re-exported by /theme |
| module-kit/src/vitest.ts | `/vitest` entry: moduleVitestConfig() (node + jsdom projects) |
| module-kit/test/ | kit self-tests; `sample-module/{good,bad,negative}`, `sample-theme/{good,broken,negative,overrides}` fixtures |
| packages/ui/src/index.ts | Main entry exports (below) |
| ui/src/{Tile,TileHeader,Pane,Icon,Button,Field,Empty,Stale,Chart}.svelte | Components |
| ui/src/context.ts | T_KEY, ICONS_KEY, identityT, useT, useIcons |
| ui/src/chart.ts, relative.ts, serial.ts | uPlot helpers, formatRelative, serial() |
| ui/src/css-modules.d.ts | Declares uPlot css import; referenced from index.ts |
| ui/src/scene/{index,kit,runner}.ts, Scene.svelte | `@dash/ui/scene` and `/scene-kit`: canvas background scenes |
| ui/src/theme-tiles/* | `@dash/ui/theme-tiles`: shared clock/weather/moon/art override parts |
| ui/test/ | components, chart, relative, scene, theme-tiles tests (jsdom; setup.ts polyfills `<dialog>`, cleanup) |
| docs/contract-changes/00N-*.md | Change logs per contract version (002 v2 ... 005 v5) |

package.json exports: kit `.`, `./testing`, `./client`, `./theme`, `./vitest`; ui `.`, `./scene`, `./scene-kit`, `./theme-tiles`.

## Interfaces

### ModuleManifest (contract/manifest.ts)
Fields: `id` (ID_RE `/^[a-z][a-z0-9-]{1,31}$/`), `name`, `description`, `version` (semver), `icon`, `scope: 'user'|'shared'`, `multiInstance`, `tile {default,min,max: TileSize; staleAfterSec?}`, `settings` (z.object, per instance), `config` (z.object, admin module-wide), `levels: ('view'|'edit')[]`, `jobs: JobSpec[]`, `publishes`/`subscribes: EventName[]`, `outbound: OutboundRule[]`, `rootMounts?: {prefix, auth:'session'|'appPassword'}[]` (core allowlists per id), `secrets?: {name,label}[]`, `provides?`/`queries?: QueryName[]` (cross-module queries answered / asked), `page?: {order, title, icon}` (full page at `?p=<id>`), `defaultLevel?`.
- JobSpec: `{name, intervalSec (>=5), mode:'always'|'whenViewed', per:'instance'|'module', timeoutSec? (default 30)}`.
- OutboundRule: `{kind:'host', host}` (bare hostname, https only) | `{kind:'publicUrl'}` | `{kind:'lanDevice'}`.
- `validateManifest(m): string[]` (empty = valid) checks: id, semver, tile min<=default<=max and max.w<=12, unique jobs and intervalSec>=5, host rules without `:` or `/`, secret names (SECRET_NAME_RE `/^[A-Za-z][A-Za-z0-9._-]{0,63}$/`, unique), events exist in catalog, settings/config are `z.ZodObject`, `secret` widget forbidden anywhere in `settings`, allowed in `config` only on plain object paths.
- Schema meta: `.meta({widget:'secret'})` (config only; stored via host.secrets under dotted path; removed from config GET/save), `.meta({hidden:true})` (omitted from generated forms; admin PUT keeps stored value), top-level key `lanHosts` hidden by convention. Walkers fail closed through all zod v4 containers.

### ModuleServer (contract/server.ts)
`{manifest, migrations?, setup?, teardown?, jobs?, routes?, on?, onInstanceChange?}`.
- `migrations: {id (ascending from 1), up SQL}`; only `m_<id with - -> _>_` tables.
- `setup(host)`: once per enabled module after migrations, before first job/route/handler; throw/reject/>5 s marks module failed (teardown then not called). Keep per-host state (pusher, caches) in a closure here, never module scope. Never `host.push` here: the stream is not connected yet and the module fails to load (the mock host throws too); push in `onInstanceChange('added')` or a job's first run.
- `teardown(host)`: on shutdown before DB close, only if setup succeeded; errors ignored; abandoned after 3 s.
- `jobs`: keys must equal `manifest.jobs[].name`; `(ctx: JobContext{host, instance|null, signal}) => Promise<void>`.
- `on`: keys must be in `manifest.subscribes`; `(payload, host) => Promise<void>`.
- `onInstanceChange(kind 'added'|'updated'|'removed', instance, host)`.
- `routes(r: ModuleRouter, host)`: `r.get|post|put|patch|delete(path, opts, handler)`; `r.raw(prefix, handler)` only for `manifest.rootMounts`.
- RouteOptions: `level: 'view'|'edit'` (mandatory), `body?`/`query?` zod (server answers 422 on failure), `instance?: 'required'|'optional'`.
- Instance resolution: header `x-dash-instance` -> `req.instance` (stored unparsed settings; parse with `manifest.settings`). Must belong to this module and sit on a page caller may view (owner or shared; admins get no extra). `'required'`: missing/invalid/foreign/invisible -> 404 `not_found` (same response). `'optional'`: absent -> null; present but invisible -> 404. Default: not resolved (null). Never take instance id from query/body for access decisions.
- RouteRequest: `{user{id,name,role}, level, params, query, body, headers, instance, raw}`. Handlers return JSON values, `undefined` (-> 204), or `BinaryResponse(data, contentType, cacheControl?)`. RawResponse `{status, headers?, body?}`.
- Routes mount at `/api/m/<id>/...`.

### HostServices (contract/host.ts)
- `moduleId`, `paths.dataDir` (readonly), `now(): Date` (use instead of Date.now()).
- `http.fetch<T>(url, HttpOptions)` -> `{status, headers, data, fromCache}`. Options: `method GET|HEAD|POST|PUT|DELETE`, `headers`, `body`, `as 'json'|'text'|'buffer'` (default json), `ttlSec` (GET cache, default 0), `timeoutMs` (10_000, max 30_000), `maxBytes` (2_000_000, max 20_000_000), `rule 'host'|'publicUrl'|'lanDevice'` (default host). HEAD/204/304: no body (json -> null, text -> '').
- `store.get/set/delete/keys(prefix?)` (KV); `store.db: ModuleDb {run, all, get, transaction}` (own tables only); `store.blob.put/get/delete` (<=10 MB each, <=500 MB/module, under `<dataDir>/blobs/<moduleId>/`).
- `secrets.get/set/delete` (names from manifest.secrets).
- `bus.publish(name, payload)` (typed by catalog; must be in manifest.publishes).
- `push(instanceId|null, data)`: snapshot to the SSE stream; null = module-wide snapshot shared by all instances.
- `notify({level 'info'|'warn'|'critical', title, body?, titleKey?, bodyKey?, vars?, dedupeKey? (24 h), userIds? (default all with view), url?})`.
- `config<C>()` admin config; `instances<S>()` all placed instances `{id, ownerId, pageId, settings}`; `users()` -> `{id,name,handle,role,timeZone}`; `log.debug|info|warn|error(msg, fields?)`.
- `notifications?` privileged (allow-listed id only): list/markRead/unreadCount/getMutes/setMute.

### DashError / HTTP (contract/errors.ts)
`new DashError(code, message, details?)`; `HTTP_STATUS`: unauthenticated 401, forbidden 403, not_found 404, conflict 409, invalid 422, rate_limited 429, upstream 502, internal 500. Wire body: `ErrorDto {error:{code,message,details?}}`.

### Bus events (contract/events.ts `events`; add a key to add an event)
`time.sun`, `weather.updated`, `moon.updated`, `calendar.event.changed|upcoming|started`, `calendar.day.summary`, `todo.day.summary`, `query.changed`, `basket.add.request`, `basket.remove.request`, `notification.created` (core only), `todo.create.request`, `todo.remove.request`, `todo.changed`, `wled.apply.request`, `net.connectivity.changed`, `net.device.unknown`, `device.offline`, `nas.health.changed`, `air.threshold`, `stock.threshold`, `timer.finished`, `focus.phase`, `item.readLater`, `pin.request`, `countdown.request`. Payload shapes: read the zod object in events.ts (also exports `WeatherCondition`, `TodoList`: day|week|month|deadline|shopping|chores). Modules declare in manifest `publishes`/`subscribes`; unknown names fail validateManifest.

### Core DTOs (contract/api.ts)
UserDto, MeDto (grants, csrf, totpEnabled, prefs{theme, modePolicy day|night|system|sun, locale, timeZone}), LayoutDto, InstanceDto, PageDto, SnapshotDto `{instanceId, data, updatedAt|null, stale, offlineSince?}`, NotificationDto, StreamEvent (discriminated on `type`: snapshot | notification | layout{pageId} | revoked{moduleId} | ping{at}), ErrorDto.

### Client contract (contract/client.ts)
- ModuleClient `{manifest, Tile, Detail, Settings?, page?, icons?, detail? (false = tile does not open detail)}`. `PageProps<D>` = full-page props: `data: D | null` (from the `m:<id>` snapshot), `updatedAt`, `stale`, `level`, `api`, `t`, `locale`, `timeZone`, `now()` (use it instead of `Date.now()`), `params`, `navigate(params)`, `users`, `me`, `call(method, '/api/m/...', body?)` for another module's route.
- Queries: `ModuleServer.answer?: {[Q]: (ctx: QueryCtx, args, host) => Promise<QueryResult<Q>[]>}`; `HostServices.query(name, args, {as})` -> `QueryAnswer` (`items` with `source`, `failed`). MockHost supports registered fake providers.
- TileProps: `data|undefined, updatedAt, stale, settings, instanceId, level, size, mode, api, t, locale, timeZone, isOwner, openDetail(params?)`. DetailProps: same minus size/openDetail, plus `params, close`. SettingsProps: `instanceId, value, onChange, api, t, locale, timeZone, isOwner`.
- ModuleApi: `get(path, query?)`, `delete(path, query?)`, `post/put/patch(path, body?)`, bound to `/api/m/<id>/`; sends CSRF + `x-dash-instance`; throws DashError. **GOTCHA: never put `?` or `#` in `path`.** The client rejects it before any request is sent (a rejected promise; silently broke basket, notes and todo deletes). Pass `api.get('/view', {tz})` / `api.delete('/items/x', {force: 1})`; post/put/patch carry values in the body. Lint rule `no-restricted-syntax` in `modules/**` flags the literal. Docs: write "query `tz`", not `/view?tz=`.
- `Translate = (key, fallback, vars?)`. Use `locale`/`timeZone` props for all Intl; shared page (`isOwner` false): show snapshot read-only, no caller-scoped calls.

### Theme contract (contract/theme.ts, tokens.ts)
ThemeManifest `{id,name,version,description,css[] (css[0] tokens.css), backgrounds[]{id,name,component,staticImage,staticImageNight?}, clockFaces[], icons, strings, chart{day,night: ChartPalette (>=6 series)}, pane{durationMs<=400,in,out}, tiles?}`. `validateTheme(m)`. REQUIRED_TOKENS (`--db-*`), CONTRAST_PAIRS (fg/bg 4.5, fg/surface 4.5, muted/surface 3, accent/surface 3). Context keys `THEME_CONTEXT_KEY 'dash:theme'`, `T_CONTEXT_KEY 'dash:t'`, `ICONS_CONTEXT_KEY 'dash:icons'`. ThemeSeam provided by engine. Themes scope tokens as `:root[data-theme="<id>"][data-mode="day|night"]`.

### module-kit runtime (`@dash/module-kit`)
- `defineManifest`, `defineServer` (throws if jobs keys != manifest.jobs, or `on` keys not in subscribes), `defineClient`, `defineTheme`.
- `createSnapshotPusher(host) -> {push(instanceId|null, data): boolean, forget(id), forgetAll()}`; JSON-text dedupe (keep key order stable); call `forget` in `onInstanceChange('removed')`; failed push not remembered.
- `newId(now: Date = new Date())` uuid v7 (pass `host.now()`). `abortable(signal, p)` rejects `DashError('upstream','aborted')` on abort; wrap awaited host calls in jobs.

### module-kit testing (`/testing`, `/client`, `/theme`, `/vitest`)
- `createMockHost(manifest, {now?, dataDir? ('/tmp/dash-mock-data'), providers?})` (`providers`: fake answers for `host.query`) -> MockHost: in-memory better-sqlite3, records `pushed`, `published`, `notified`, `requests`; `respond(urlSubstringOrRegex, {status,data,headers}|Error|'hang')`, `abortPending()`, `setNow`, `advance(ms)`, `setConfig`, `setInstances`, `setUsers`.
- `applyMigrations(host, migrations)` (uses `exec`, id order); `createMockHostWithSetup(server, {now?, prepare?})` = migrations -> prepare -> setup.
- `createMockRouter(server, host, {canView?})` -> `{call(method, path, {level, body?, query?, user?, instance?}) -> {status, body}, routes[]}`; validates body/query (422), enforces level, instance rules, 204 for undefined, errors via HTTP_STATUS.
- `loadFixture(moduleDir, name)` reads `<moduleDir>/fixtures/<name>.json|.xml|.ics|.txt`.
- `moduleVitestConfig()` projects: `node` (excludes `*.client.test.ts`, `tests/client.test.ts`), `client` (jsdom + svelte, includes those).

## Flow
1. Module authoring: `defineManifest` -> `defineServer({manifest, migrations, setup, jobs, routes, on})` -> `defineClient({manifest, Tile, Detail})`.
2. Server loads module: validateManifest -> migrations -> `setup(host)` -> jobs/routes/bus handlers.
3. Request: `/api/m/<id>/<path>` -> auth + level check -> zod body/query (422) -> optional instance resolve (404) -> handler -> JSON | 204 | BinaryResponse; thrown DashError -> `HTTP_STATUS[code]` + ErrorDto.
4. Snapshot: job/route computes data -> `pusher.push(instanceId|null, data)` -> `host.push` -> SSE `StreamEvent {type:'snapshot'}` -> client Tile `data`/`updatedAt`/`stale`.
5. Contract change: edit contract, bump `CONTRACT_VERSION`, add `docs/contract-changes/00N-<name>.md`, tag `contract-vN`.

## Invariants / gotchas
- Contract versioning: `CONTRACT_VERSION` is an integer in ids.ts, currently 5. Additive changes bump it; breaking = required new member (e.g. v3 `HostServices.paths`) needs migration notes. Each bump gets `docs/contract-changes/00N-*.md` (format: problem / change / affected / migration) and tag `contract-vN`. `tools/docs.test.ts` fails when the highest entry number differs from `CONTRACT_VERSION`. Contract/kit edits go through the orchestrator.
- Import boundaries: modules import only contract, module-kit, ui. Themes only contract, ui. Import test helpers only from `/testing`, `/client`, `/theme`; root `@dash/module-kit` is prod-safe (never import mock-host in prod code).
- Time: use `host.now()`, never `Date.now()`; pass `locale`/`timeZone` to Intl; server TZ is UTC.
- All visible text via `t(key, fallback)`; module keys use `m.<id>.*`, module name `module.<id>.name`. Client suite fails on bare text (exempt: `[data-value]` formatted data, `[data-user]` user content; prose inside data-value is an offender).
- `secret` widget never in `settings`; secrets only via host.secrets; snapshots must not contain secrets (suite checks with sentinel `S3CR3T-`).
- Module tables prefix `m_<id_underscored>_`; suite statically checks migrations (SQL comments stripped, quotes respected).
- Pusher state must be per host (closure from `setup`), not module scope. `defineServer` throws on job/on key mismatch.
- Mock router answers 204 for `undefined`; assert 204 not 200 on delete-style routes.
- Tile props `size` only for Tile; Detail has `params` + `close`.
- UI: use `data-part="tile|tile-head|tile-title|pane|pane-title|topbar"` hooks for theme CSS, not class names. Tile/Pane apply `--db-shadow`, `--db-tile-clip`, `--db-font-heading`, `--db-heading-case`, `--db-heading-track`. Root has `data-intensity="full|calm|static"`.
- `@dash/ui/scene` is a separate entry so the shell does not load it; Chart lazy-loads uPlot. Budgets: module chunk < 60 KB gzip (charts excluded), shell < 150 KB.

## @dash/ui exports
- Main (QoL): `Button` prop `size?: 'md'|'sm'|'icon'` (`sm`/`icon` still reach 44 px under `pointer:coarse`); `ConfirmButton` (`label`, `confirmLabel?`, `onconfirm`, `variant`=danger, `size`, `disabled`, `ariaLabel?`; two-step inline confirm that disarms after 4 s) for every destructive action; `InlineError` (`message`, `onretry?`; `role=alert`); `formatDateTime(value, {timeZone, locale?, style})`, style `date|dateLong|time|datetime|weekday|weekdayDate` (use instead of hand-rolled Intl). `TileHost` (shell) already shows the stale chip generically; modules do not render their own.
- Main (kitchen additions): `ChecklistRow` (`checked`, `label`, `ontoggle`, `meta?`, `disabled?`, `progress?`, `onopen?`, `children?`; 44 px box), `TagChip`, `TagPicker` (mode `pick|filter`, `oncreate`), `RangePicker` + `resolveRange` (today/thisWeek/nextWeek/thisMonth/custom), `UserChip` (+ `userColor`, `initials`, `USER_PALETTE`), `CalendarItem`, `scrollFocus`.
- Main: `Tile` (props title, icon?, stale?, offlineSince?, updatedAt?, now?, onSettings?, onOpen?, actions?, children), `TileHeader`, `Pane` (title, onClose, returnFocus?, children; `<dialog>`), `Icon` (name, size=20, label?), `Button` (variant primary|ghost|danger, busy, native attrs), `Field` (label, help?, error?, children snippet gets `{describedBy, invalid}`), `Empty` (text), `Stale` (text?), `Chart` (kind line|area|bar|spark, series[{label, points [t,v|null][]}], unit?, height?, maxPoints=300, ariaLabel?, locale?, timeZone?), `downsample`, types ChartKind/ChartSeries, `formatRelative(date, now, t)`, `serial(fn)`, `T_KEY`, `ICONS_KEY`, `identityT`, type IconSource.
- Context helpers `useT()`, `useIcons()` in context.ts (not re-exported from main; theme-tiles re-exports `useT`).
- `@dash/ui/scene`: `Scene` component + kit; `/scene-kit`: `clamp, lerp, rng(seed), mix, litFraction, moonPath, fillMoon, fillSky, glow, wetness, rainField, WEATHERS`, types SceneFrame/SceneSetup/SceneDraw/SceneCreate. Runner caps 30 fps.
- `@dash/ui/theme-tiles`: `ArtTile, ClockExtras, WeatherLines, MoonLines`, data helpers (ClockData, WeatherData, MoonData, formatTemp, conditionLabel...), `wallClock`, `useNow`, `identityTranslate`.

## Tests
- Run: `pnpm --filter @dash/contract test`, `@dash/module-kit test`, `@dash/ui test`; module: `pnpm --filter @dash/module-<id> test`. Typecheck: kit `tsc --noEmit`, ui `svelte-check`.
- Contract suites a module must run:
  - `runServerContractSuite(server, {moduleDir, happyHttp?(host), viewWrites?: ['POST /read'], queryPrivacy?: {seed(host), owner, other}})`. Cases: manifest is valid; jobs match manifest; event handlers are declared; migrations only touch own tables; every route declares a level; view level cannot call edit routes (non-GET routes allowed at view only if listed in `viewWrites`); instance-scoped routes need a visible instance; job survives bad upstream; job publishes only declared events; snapshots contain no secrets; job honors abort signal; for query providers also: answers validate against the result schema, answers do not leak another user's private items (`queryPrivacy`). Jobs run against mock HTTP; provide `happyHttp` fixtures via `loadFixture`.
  - `runClientContractSuite(client, {moduleDir, tileFixture, detailFixture?, tileOnly?, minSize?})` (jsdom; locale `de-DE`, zone `Asia/Kolkata`). Cases: tile renders with fixture data; data undefined; stale; min and max size; detail renders; all visible text goes through t(); view level shows no edit controls (mark edit controls with `data-edit`).
  - `runThemeContractSuite(theme, {themeDir})`: manifest valid; tokens.css defines REQUIRED_TOKENS day+night; contrast pairs; static image files; clock faces render 2x1 and 6x4; backgrounds render full/calm/static; no @import / foreign url(); fonts exist; icons safe svg; reduced motion; size budget; tile overrides get the module client contract. `runSceneSuite(theme)` for canvas scenes.
- Fixtures: `<moduleDir>/fixtures/*.json|xml|ics|txt`; no live network. Kit negative fixtures under module-kit/test/sample-*/negative prove the suites catch violations.

## Extend here
- New bus event: add key + zod in contract/events.ts (orchestrator), bump version, note in docs/contract-changes; test in contract/test/events.test.ts.
- New HostServices member: host.ts, then mock-host.ts (`createMockHost`) and the real host in apps/server; bump version; update hand-built hosts in tests.
- New manifest rule: validateManifest in manifest.ts + manifest.test.ts.
- New suite case: add to `serverContractCases`/`clientContractCases`/`themeContractCases` and a negative fixture in module-kit/test/sample-*; test in suite*.test.ts, negative*.test.ts.
- New UI component: add `.svelte` in ui/src, export from index.ts, test in ui/test/components.test.ts; use `useT()` for text and `data-part` for theme hooks.
- New icon key: ICON_KEYS in theme.ts (themes may then supply it in `icons`).
