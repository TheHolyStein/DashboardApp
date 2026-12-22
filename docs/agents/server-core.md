# server-core (apps/server runtime core)

Single Node process: config -> SQLite -> module loader/host -> bus/snapshots/stream/scheduler -> Fastify app. Paths below relative to `apps/server/src/` unless noted. There is NO revision counter anywhere: freshness = `snapshots.updated_at` + `job_ok` + server push over SSE.

## Files

| Path | Role |
|---|---|
| main.ts | `start(env, opts)`: boot, listen, housekeeping timer, signals; exports `Started`, `StartOptions` |
| seams.ts | `AuthSeam`, `SessionUser`, `CoreSeam`, `AppConfig` (orchestrator-owned; edit by no track) |
| core/compose.ts | composition root `compose()`; builds whole service graph; `lanHostsOf` |
| core/app.ts | `buildApp(AppDeps)`: Fastify, security headers, route mounting order |
| core/config.ts | `loadConfig(env)` DASH_* parsing, one aggregated error |
| core/db.ts | `openDb` (WAL pragmas), `backupTo` |
| core/migrate.ts | `migrateCore` (drizzle/*.sql), `migrateModule`, SQL tokenizer + scope asserts |
| core/schema.ts | Drizzle definitions of core tables (types only; SQL is the truth) |
| core/modules/loader.ts | `loadModules`, `teardownModule(s)`, `withTimeout`, `ROOT_MOUNT_ALLOW` |
| core/modules/host.ts | `createHost(moduleId, HostDeps)` -> `HostServices` |
| core/modules/query.ts | `createQueryBroker`: fan-out of `host.query` to provider modules |
| core/modules/router.ts | `mountModule`: `/api/m/<id>/*` gate pipeline + root mounts |
| core/modules/module-db.ts | `createModuleDb`, `assertStatementScope` (prefix-scoped SQL) |
| core/modules/deps.ts | interfaces: `LoadedModule`, `Scheduler`, `Bus`, `Stream`, factories, `LoggerLike`, `VisibilityDep` |
| core/bus.ts | `createBus`, `wireModuleSubscriptions` |
| core/store.ts | `createStoreFactory`: kv + blobs |
| core/snapshots.ts | `createSnapshots`: store/read snapshots, stale calc, 256 KB cap |
| core/stream.ts | `createStream` SSE hub; `registerStreamRoutes` |
| core/scheduler.ts | `createScheduler` single-timer job runner |
| core/instances.ts | instance routes, `createInstanceReader`, `createModuleState`, `notifyInstanceChange`, `sendLayout` |
| core/pages.ts | page routes, `ensureStarterPage` |
| core/visibility.ts | `canSeePage`, `createVisibility` |
| core/features.ts | `CoreFeature`, `FeatureDeps` (links/launcher/push plug-in contract) |
| core/errors.ts | `mapError`, `errorHandler`, `errorBody`, `notFoundBody` |
| core/logger.ts | `createDeferredLogger` (logger before Fastify exists) |
| core/ids.ts | `uuidv7(now)` |
| core/version.ts | `SERVER_VERSION` (esbuild define `__DASH_VERSION__` or package.json) |
| core/static.ts | `registerStatic`, SPA fallback, not-found handler |
| core/offline.ts | `createOfflineState` (internet down flag) |
| core/audit.ts, csrf.ts, secrets.ts, config-secrets.ts, admin-modules.ts, notifications.ts | adjacent core files (audit_log writer; `secured`/`requireCsrf`/`parseWith`; AES-GCM secrets; admin secret fields; admin routes; notifications) |
| core/{http,push,launcher,links,backup-cli,doctor*}.ts/dirs | other agents' areas |
| test/core/** | vitest suites (see Tests) |

## Interfaces

### Config (`loadConfig`)
- `DASH_DATA_DIR` (default `./.data`), `DASH_CONFIG_DIR` (default `<dataDir>/config`), `DASH_PORT` (default 8787; 0 = free port, rejected in production), `NODE_ENV` (development|production|test), `DASH_HOST` (must be `127.0.0.1` or empty), `DASH_BASE_URL` (http/https, trailing slashes stripped; default `http://127.0.0.1:<port>`), `DASH_SECRET_KEY_FILE` (default `<configDir>/secret.key`).
- `AppConfig` = `{dataDir, configDir, host:'127.0.0.1', port, baseUrl, secretKeyFile, env}`. DB file: `<dataDir>/dashboard.sqlite`.

### Module loading -> `LoadedModule`
`{id, server: ModuleServer, host: HostServices, enabled, failed?, setupRan}`. Registry = generated `serverModules` (`src/generated/modules.ts`, produced by `pnpm gen` = `tools/gen-registry.ts`; gitignored/absent until gen; tests pass `opts.registry`). Each entry `() => Promise<{default: ModuleServer}>`.

Loader steps per module (`loadModules`, never throws for one module's fault; failure -> `failed` reason, `enabled:false`, `host` undefined, logged `module failed to load`):
1. dynamic import `default`; id = `manifest.id`.
2. `problemsOf`: `validateManifest` + every `manifest.jobs[].name` has `server.jobs[name]` and vice versa; every `server.on` key is in `manifest.subscribes`; every `manifest.rootMounts[].prefix` is in `ROOT_MOUNT_ALLOW[id]` (only `calendar`: `/dav`, `/.well-known/caldav`).
3. duplicate id -> failed.
4. `migrateModule(db, id, server.migrations ?? [])`; `INSERT OR IGNORE module_state`; `enabled = module_state.enabled !== 0`.
5. `makeHost(server)` -> `createHost`.
6. if enabled and `server.setup`: `withTimeout(setup(host), SETUP_TIMEOUT_MS=5000)`; error -> failed `setup failed: ...`. `setupRan = ran || (enabled && !setup)`. A module disabled at boot is NOT set up (done later by admin enable via `ensureSetUp`).
- Teardown: `teardownModules` concurrently (`allSettled`), each `TEARDOWN_TIMEOUT_MS=3000`; only if `setupRan`; sets `setupRan=false`.
- `mod.enabled`/`failed`/`setupRan` are read live everywhere (router, scheduler, bus, instance routes); `isAvailable(m)` (instances.ts) = loaded && enabled && setupRan.

### `host` (HostServices, built by `createHost`, all bound to moduleId)
| Member | Impl |
|---|---|
| `moduleId`, `paths.dataDir` (frozen) | from config |
| `http.fetch` | `deps.http(id, manifest)` = `createHttp` (core/http/client.ts; enforces manifest `outbound`; cache in `http_cache`; lan devices from `lanHostsOf` = `module_state.config.lanHosts`) |
| `store.get/set/delete/keys(prefix)` | `kv` table; key 1-200 chars; JSON value <= 256 KB; `undefined` rejected |
| `store.blob.put/get/delete` | files `<dataDir>/blobs/<moduleId>/<sha256(key)>` + `.meta` (`{contentType}`), mode 0600/dir 0700, atomic writes, <= 10 MB each, <= 500 MB per module, per-module write mutex; contentType must match `type/subtype` (<=100) |
| `store.db` | `createModuleDb`: `run/all/get/transaction`; every statement checked by `assertStatementScope` (single SELECT/WITH/INSERT/UPDATE/DELETE/REPLACE, only tables prefixed `m_<id with - -> _>_`, else DashError `forbidden`) |
| `secrets.get/set/delete` | `createSecretsFactory`; AES-256-GCM, AAD `<moduleId>\0<name>`, table `secrets` |
| `bus.publish(name, payload)` | `bus.publish(moduleId, ...)` |
| `push(instanceId\|null, data)` | `snapshots.push(moduleId, ...)`; null = module-wide snapshot; may THROW `invalid` (undefined, non-JSON, > 256 KB) |
| `notify(n)` | `notifications.notify(moduleId, n)` |
| `notifications` | only present when `PRIVILEGED.notifications` lists the module id (notifications.ts; to grant it to another module, add the id to that array): list/markRead/unreadCount/getMutes/setMute |
| `config<C>()` | `module_state.config` parsed with `manifest.config`; throws `invalid` on mismatch |
| `instances<S>()` | placed instances (`ModuleInstance`: id, ownerId, pageId, settings) read live |
| `users()` | `auth.listUsers()` + `timeZone` from `users.prefs` (IANA, fallback `UTC`) |
| `log.debug/info/warn/error(msg, fields?)` | child logger `{module}` of deferred logger |
| `query(name, args, {as})` | `createQueryBroker` (core/modules/query.ts): name must be in the caller's `manifest.queries`; asks modules that list it in `provides` and implement `answer[name]`, skips those the user has no grant for, 2 s timeout each; returns `{items, failed}` |
| `now()` | injected clock |

### Module HTTP gate (`mountModule`, base `/api/m/<id>`; failed modules are not mounted -> global 404)
Order per request: `requireUser` (401) -> `requireAvailable` (404 if failed/disabled/not set up) -> `levelFor` none (403) -> route `level:'edit'` but user `view` (403) -> `requireCsrf` for non-GET (403, header `X-CSRF`) -> instance resolution via header `x-dash-instance` when route `instance` is `'required'|'optional'` (404 on any failure; visible via `canSeePage`) -> zod `query`/`body` (`invalid`, 422 with `{in, issues}`) -> handler. Handler return: `BinaryResponse` (nosniff, optional cache-control), `undefined` -> 204, else JSON. Request headers given to handler exclude `cookie` and `x-dash-instance`; `authorization` only on appPassword root mounts. Unknown subpaths go through same gate then 404. A throw in `server.routes(router, host)` sets `mod.failed` (routes already registered answer 404).
- `router.raw(prefix, handler)` for allow-listed `rootMounts` (WebDAV methods added, raw Buffer bodies; `mount.auth === 'appPassword'` uses `auth.verifyAppPassword`, no CSRF).

### Bus (`createBus`)
- `publish(from, name, payload)`: drops (warn log, no throw) on unknown name, publisher lacks name in `manifest.publishes`, `notification.created` from non-core, or payload failing `events[name].safeParse`. Delivery via `queueMicrotask`, per-subscriber try/catch, async rejections logged; logs carry module + event only.
- `subscribe(moduleId, name, fn)`: throws if name unknown or not in `manifest.subscribes` (except `'core'`).
- `wireModuleSubscriptions`: registers `server.on[name](payload, host)`; skipped at delivery when module failed/disabled/not set up.
- Catalog: `packages/contract/src/events.ts` (`events` zod map, e.g. `time.sun`, `calendar.event.*`, `todo.*`, `notification.created`, `net.connectivity.changed`, `focus.phase`).

### Snapshots (`createSnapshots`)
- Table `snapshots(id, module_id, instance_id NULL, data json, updated_at ISO, job_ok)`; unique index on `(module_id, coalesce(instance_id,''))` (migration 0001).
- `push` -> upsert (job_ok=1, updated_at=`now()`), then `onStored` -> `stream.sendSnapshot`. `MAX_SNAPSHOT_BYTES = 256*1024`.
- `forInstance(m, i)` = own row else module-wide row (`instance_id NULL`). Also `get`, `ofModule`, `markJobFailed`, `needsInternet`, `toDto`.
- `toDto` -> `SnapshotDto {instanceId, data, updatedAt, stale, offlineSince?}`. `stale = !jobOk || age > limit`; limit = `manifest.tile.staleAfterSec` else `2.5 * min(jobs.intervalSec)` else none. If `needsInternet` (any outbound rule not `lanDevice`; module `network` exempt) and offline: `stale:true` + `offlineSince`.

### Stream (SSE) `createStream`
- Routes: `GET /api/stream` (session; no level), `POST /api/stream/view` body `{instanceIds: string[<=200]}` -> 204 (session + CSRF; filters to `viewable(user)`; `noteView`; `scheduler.markViewed`).
- Wire: `data: <StreamEvent JSON>\n\n`, first `: connected`. `StreamEvent` (contract api.ts): `snapshot{snapshot}`, `notification{notification}`, `layout{pageId}`, `revoked{moduleId}`, `ping{at}` (every `PING_INTERVAL_MS`=25 s).
- On connect: sends current snapshots of visible+granted instances, then module-wide snapshots (instance id `m:<moduleId>`) of granted modules with a `manifest.page`, then cached core values. A module-wide push of such a module also goes to every granted, connected user, tile or not. `MAX_STREAMS_PER_USER=6` (oldest closed), `MAX_QUEUED_BYTES=1 MB` (slow client destroyed).
- API (`StreamService`): `sendSnapshot(moduleId, instanceId|null, stored)` (to `visibility.viewersOf` with grant != none and module not muted for that conn), `sendToUser`, `sendCore(key, data, userIds?)` (snapshot with `instanceId: 'core:<key>'`, cached and replayed on connect; e.g. `core:offline` `{offline, since}`), `disconnectUser(userId, moduleId?)`, `viewable`, `noteView`, `hasVisibleClient` (view post within `VISIBLE_TTL_MS`=45 s AND open conn; used to skip Web Push), `close`.
- Grants: `auth.onGrantsChanged` -> level none: mute module + `revoked` event; else unmute + resend current snapshots.

### Scheduler (`createScheduler`)
- `register(mod)`, `syncInstances(moduleId)`, `markViewed(ids, at)`, `setMinimal(on)` (launcher minimal mode: only `CRITICAL_MODULES` = calendar, notifications, nas, network keep `always` jobs), `recover()` (internet back: overdue/backoff jobs spread <= 60 s), `runNow(moduleId, job, instanceId?)` (rejects `not_found`), `status()`, `start()`, `stop()`.
- Jobs: `manifest.jobs[]: JobSpec {name, intervalSec, mode:'always'|'whenViewed', per:'module'|'instance', timeoutSec?}`; handler `server.jobs[name]({host, instance, signal})`. Table `job_state(module_id, job, instance_id '' , last_run_at, last_ok_at, failures, next_run_at)`.
- One timer armed for the earliest eligible `next_run_at`; `maxConcurrent` 4 FIFO; interval jitter x0.9-1.1; failure backoff `intervalSec * 2^failures` capped 3600 s; recovery spread `min(intervalSec,60)` s; `whenViewed` needs a `markViewed` within `VIEW_WINDOW_MS`=90 s; default timeout 30 s then abort + 5 s grace. After each run: persist state and `UPDATE snapshots SET job_ok` (ok -> 1, fail -> 0, so snapshot turns stale).

### Core routes mounted by `buildApp`
| Route | Level | Notes |
|---|---|---|
| `GET /api/health` | none | `{ok, version, contract}` |
| `/api/pages` GET/POST, `/api/pages/:id` PATCH/DELETE, `PUT /api/pages/:id/layout` | session (+CSRF non-GET), owner for writes | pages.ts; last page undeletable (`conflict`); sends `layout` events to `pageAudience` |
| `POST /api/instances`, `PATCH|DELETE /api/instances/:id` | session + CSRF, page owner; POST and PATCH also need the module available and grant != none, DELETE does not, so tiles of revoked or disabled modules can be removed | instances.ts; single-instance modules -> `conflict`; settings validated with `manifest.settings`; calls `onInstanceChange(kind, instance, host)` then `scheduler.syncInstances`, `layout` event, snapshot send on add |
| `/api/admin/modules*` (config, secrets, enabled) | admin | admin-modules.ts; `PUT .../enabled` runs setup/teardown serialized per module, audit `admin.module.enable|disable` |
| `/api/notifications*` | session | notifications.ts |
| auth plugin routes (`/api/auth/*`, `/api/me`, `/api/admin/users|grants`) | - | see auth docs |
| `feature.routes(app)` | - | links, launcher, push (their docs) |
- Errors: `{error:{code,message,details?}}`; `mapError` maps `DashError` via `HTTP_STATUS[code]`; Fastify validation -> `invalid`; unknown -> 500 `internal` (message hidden). Body limit 1 MB. Headers on every response: CSP (`default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`), nosniff, no-referrer, Permissions-Policy.
- Static: `apps/web/dist` (`DEFAULT_WEB_DIST`); `assets/*` immutable 1y, else `no-cache`; SPA fallback for GET/HEAD except prefixes `/api /dav /.well-known /apps`; else ErrorDto 404.

### DB tables (core; SQL in `apps/server/drizzle/0000..0007_*.sql`, listed in `__dash_migrations`)
`audit_log`, `pages`, `instances` (FK page cascade), `snapshots`, `kv`, `secrets`, `module_state(module_id, enabled, config json, migration_id)`, `job_state`, `notifications`, `notification_mutes`, `http_cache`, `push_subscriptions`; auth tables from 0003-0005. Module tables `m_<id_>_*` created by module migrations (`Migration {id>=1 unique ascending, up}`; `module_state.migration_id` tracks; each in an immediate transaction; scope-checked by `assertMigrationScope`).

## Flow

### Boot order (`main.ts start`)
1. `loadConfig(env)`; `mkdirSync(dataDir)`; `openDb` (WAL, sync NORMAL, FK on, busy 5 s).
2. `migrateCore(db)` (drizzle SQL files, filename order, one immediate txn each).
3. `now = () => new Date()` (only real clock); `createDeferredLogger`.
4. `compose()`: `createAudit` -> `loadSecretKey` (production: key file mode 0600/0640 or abort; dev/test creates it) -> `createAuth` (hook `onUserCreated` -> `ensureStarterPage`) -> `createBus` -> `createSnapshots` (onStored -> stream) -> `createNotifications` -> `createModuleState`, `createStoreFactory`, `createSecretsFactory`, http factory -> `createQueryBroker` -> `loadModules` (migrate + setup, see above) -> `migrateConfigSecrets` -> `wireModuleSubscriptions` + `broker.register` -> `createVisibility` -> `createStream` -> `createOfflineState` + `sendCore('offline')` initial -> `createScheduler` + `register` each module -> features `[links, launcher, push]` (`createXFeature(featureDeps)`).
5. `buildApp`: security headers hook, error handler, auth plugin, `/api/health`, `mountModule` per module, stream routes, pages/instances/notifications/admin routes, `feature.routes`, static + notFound. `logger.attach(app.log)`.
6. `app.listen(127.0.0.1:port)`; then `scheduler.start()` (initial `next_run_at`: persisted future value kept, else random spread); `startFeatures()` (timers start only here); housekeeping `setTimeout` first 60 s then hourly (unref).
7. Housekeeping (`compose.housekeeping`): purge http cache, notifications (30 d retention), sessions, login limiter; each isolated try/catch.
8. Shutdown (`close`, idempotent; SIGTERM/SIGINT; 2nd signal exits 1; 10 s hard timeout): clear timer -> `scheduler.stop()` (abort running jobs, 5 s grace) -> `app.close()` (preClose closes SSE) -> `teardown()` (features `stop`, then module `teardown`) -> `db.close()`. A failed boot unwinds the same pieces.

### Snapshot push path
module job/route -> `host.push(instanceId|null, data)` -> `snapshots.push` (validate, cap, upsert) -> `stream.sendSnapshot` -> `visibility.viewersOf` (owner of page or all users if shared) -> filter `auth.levelFor != none` and not muted -> `toDto` (staleness at send time) -> SSE write per connection.
Client reconnect/first load: stream replays `currentFor(user)`; no cursor/revision needed.

### Instance create
`POST /api/instances` -> page owner check -> module available + grant -> `manifest.settings` parse -> insert row -> `onInstanceChange('added')` -> `scheduler.syncInstances` -> `layout` to page audience -> existing snapshot sent.

### Event flow
module A `host.bus.publish` -> manifest/schema checks -> microtask -> subscribers' `server.on[name](payload, hostOfSubscriber)`.

## Invariants / gotchas
- Clock: the server process creates its clock in `main.ts` and everything receives `now`; CLI entry points create their own. Use `host.now()`; tests inject fake time.
- `compose` populates `modules` AFTER `loadModules`; `manifests()` closure reads it lazily (bus/snapshots/auth need it earlier).
- `stream` is assigned after snapshots/notifications are built (closures); do not call `stream` before compose finishes.
- Bind loopback only; `DASH_HOST` other than 127.0.0.1 aborts boot.
- Module lifecycle flags are mutable at runtime (admin enable/disable); never cache `enabled`/`failed`/`setupRan`.
- Sync SQL in handlers: `store.db` is synchronous better-sqlite3; keep transactions short.
- `host.push` can throw; jobs should let it propagate (job failure -> backoff + stale).
- Logs must never carry payloads/secrets; `DEFAULT_LOGGER` redacts auth/cookie headers and `req.body`.
- Visibility rule has no admin exception: `canSeePage` = owner or `shared === 1`.
- `ROOT_MOUNT_ALLOW` is hardcoded per module id; adding a root mount needs this + manifest `rootMounts`.
- Core-only: `notification.created` event; `host.notifications` privileged list `PRIVILEGED`.
- Migrations: core SQL is append-only numbered files (drizzle dir copied by build.mjs next to bundle); `schema.ts` must be kept in sync by hand. Module migration ids strictly increasing; SQL may touch only own prefix.
- Blob key never becomes a path (sha256). KV/blob limits throw `invalid`.
- Stale offline: snapshot of internet-dependent modules gets `offlineSince` instead of plain stale.
- Scheduler `register` replaces entries; `syncInstances` purges `job_state` rows of removed instances.
- Ownership: server core paths = `apps/server/src/core/**`, `main.ts`; `seams.ts` and contract are orchestrator-only.

## Tests
- `apps/server/test/core/*.test.ts` (vitest, no network, fixtures in `test/core/fixtures`): `wiring` (start() end to end), `app`, `modules` (loader/host/router), `bus`, `store`, `snapshots.offline`, `stream`, `scheduler*` (fake timers via injected `setTimeout`, recover/recovery), `pages`, `admin-modules`, `admin-secrets`, `gating`, `hardening`, `lifecycle`, `migrate.scope`, `db*`, `secrets`, `visibility-rule`, `host-paths`, `bundle`; subdirs `launcher/`, `links/`, `push/`.
- Helpers: `test/core/helpers.ts` (`stubAuth`, `testAuth` header-driven `x-test-user`, csrf `csrf-<id>`, `TEST_USERS`), `module-env.ts`, `pages-env.ts`, `http-env.ts`.
- Run: `pnpm --filter @dash/server test` (no pretest: run `pnpm gen` first; root `pnpm test` runs it first); `pnpm check` for everything. Tests call `start(env, {logger:false, registry, webDistDir})` with `DASH_PORT=0`.

## Extend here
- New host service: add to `HostServices` in `packages/contract/src/host.ts` (orchestrator), add dep to `HostDeps` + member in `createHost`, build the factory in `compose.ts` and pass it in `makeHost`; test in `test/core/modules.test.ts`.
- New core feature (timers/routes): implement `CoreFeature` factory taking `FeatureDeps`, add to the `features` array in `compose.ts`; timers only in `start`, cleanup in `stop`.
- New stream event type: extend `StreamEvent` in `packages/contract/src/api.ts` (orchestrator), emit via `stream.sendToUser/sendCore`; client in web shell.
- New core table: add `apps/server/drizzle/000N_<name>.sql` (next number), mirror in `core/schema.ts`; no code needed for migration run.
- New core route: use `secured(app, auth, method, url, handler)` (session + CSRF), register in `app.ts` (inside `pagesApi` block if it needs `CoreRouteDeps`); keep it before `registerStatic`.
- New env var: add parsing + problems entry in `config.ts`, extend `AppConfig` in `seams.ts` (orchestrator).
- New housekeeping purge: add a `[name, fn]` step in `compose.ts` `housekeeping`.
- Scheduler tuning (limits/backoff): constants at top of `scheduler.ts`; cover in `scheduler*.test.ts`.
