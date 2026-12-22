# Server platform subsystems (apps/server/src/core)

Core-owned services outside module code: host.http (SSRF-guarded), Web Push, app launcher, module links, notifications, audit, secrets, admin module API, CSRF helpers, doctor, backup CLI. Area root = `apps/server/src/core/`. Tests in `apps/server/test/core/`.

## Files
| path | role |
|---|---|
| http/client.ts | `createHttp`: host.http impl, DNS pin, redirects, cache, limits |
| http/guard.ts | address classification, `checkUrl` per rule, `checkAddresses`, LAN entry parsing |
| http/redirect.ts | pure `decideRedirect` policy, `MAX_REDIRECTS`=3 |
| http/cache.ts | `http_cache` table helpers, `cacheKey`, `purgeExpiredCache` |
| push/index.ts | `createPushFeature`: wires subs, vapid, sink, routes |
| push/routes.ts | `/api/push/*` routes + zod bodies |
| push/sink.ts | notification sink: filter, build payload, send via host.http |
| push/subscriptions.ts | `push_subscriptions` CRUD, endpoint allowlist, key validation |
| push/vapid.ts | VAPID key pair in core secrets, subject from base URL |
| launcher/config.ts | launcher.yaml schemas (installer strict, service picked), workdir rules |
| launcher/index.ts | `createLauncherFeature`, `probeLoopback` |
| launcher/service.ts | `createLauncher` state machine, `createSystemctl` |
| launcher/routes.ts | `/api/launcher*` routes |
| launcher/render.ts | `cli launcher:render`: units, scripts, caddy, polkit, apps.tsv |
| links/registry.ts | `registerLinks`, Link/LinkContext types, trip logic, option form fields |
| links/index.ts | `allLinks`, `createLinksFeature`, kv `core-links`, `/api/admin/links` |
| links/*.ts (11) | one built-in link each (see Interfaces) |
| backup/create.ts | online SQLite backup copy, `verifyDatabase`, `notifyAdmins` |
| backup/retention.ts | pure archive retention (`chooseRetention`, `expiredRemote`, `archiveName`) |
| notifications.ts | notification service, sinks, `/api/notifications*`, purge |
| audit.ts | `createAudit` over `audit_log` |
| secrets.ts | AES-256-GCM `createSecretsFactory`, `loadSecretKey` |
| config-secrets.ts | declared secrets, strip secret paths, legacy config->secrets migration |
| admin-modules.ts | `/api/admin/modules*` list/config/secrets/enable |
| csrf.ts | `secured`, `requireCsrf`, `csrfOk`, `parseWith` |
| doctor.ts | doctor checks/thresholds/report formatting (pure) |
| doctor-probes.ts | real probes (systemctl, tls, sqlite, ufw, apt), `doctorMain` |
| backup-cli.ts | `backupMain`: create/verify/prune/prune-remote/notify |
| test/core/{http*.test.ts, push/, launcher/, links/, notifications.test.ts, secrets.test.ts, admin-*.test.ts, backup.test.ts, doctor.test.ts} | vitest suites per subsystem |

## Interfaces

### host.http (http/)
- `createHttp(moduleId, manifest, deps: HttpDeps): HostServices['http']` -> `{ fetch<T>(url, opts): Promise<HttpResult<T>> }`; result `{status, headers, data, fromCache}`.
- `HttpDeps`: `db`, `lookup` (dns.lookup), `lanDevices(moduleId)->string[]` (admin device list, `host` or `host:port`), `now?`, `connect?` (test-only redirect of the already-checked address).
- Opts used: `rule` ('host' default | 'publicUrl' | 'lanDevice'), `method`, `headers`, `body`, `as` ('json' default|'text'|'buffer'), `ttlSec`, `timeoutMs` (default 10 s, max 30 s), `maxBytes` (default 2 MB, max 20 MB).
- Errors: `DashError('forbidden')` rule/address violations, https->http redirects, and a redirect to another host under rule `host`; `'upstream'` timeout/too large/bad JSON/too many or invalid redirects/unsupported encoding/DNS; `'invalid'` bad URL.
- Rules (`guard.ts:checkUrl`): host = https, default port, hostname in `manifest.outbound` `{kind:'host'}`; publicUrl = needs `{kind:'publicUrl'}`, http(s), port 80/443, all addresses must classify `public`; lanDevice = needs `{kind:'lanDevice'}`, http(s), host(+port) in `lanDevices`, all addresses must be `private`. Credentials in URL always forbidden. Test-only exception: `DASH_TEST_ALLOW_HOSTS` (`127.0.0.1:<port>` list), honoured only when `NODE_ENV=test`.
- `classifyAddress(ip)`: public|private|loopback|linklocal|reserved. 100.64/10 (Tailscale CGNAT) = private. v4-mapped/compat, NAT64, 6to4 unwrapped. Unparseable = reserved.
- Exports: `classifyAddress`, `purgeExpiredCache(db, now)` (deletes rows >24 h past expiry), `parseLanEntry`, `effectivePort`, `urlHostname`.
- Table `http_cache(key,status,headers,body,expires_at,etag)`; key = sha256 of `[moduleId, method, url, accept/accept-language/authorization]`.

### Push (push/)
- `createPushFeature(deps: FeatureDeps): CoreFeature` (registers sink via `deps.notifications.registerNotificationSink`; routes only).
- Routes (all via `secured`: session 401, CSRF on non-GET; no admin gate, per-user):
  - GET `/api/push/key` -> `{publicKey}` (creates VAPID pair lazily)
  - POST `/api/push/subscribe` body `{endpoint(<=500), keys:{p256dh(65B b64url), auth(16B)}, ua?}` -> `{id}`; 422 unknown push host/invalid keys; 409 conflict at 20 devices/user (`MAX_DEVICES`)
  - DELETE `/api/push/subscribe` body `{endpoint}` -> 204
  - GET `/api/push/settings` -> `{minLevel, devices:[{id,ua,createdAt,lastOkAt}]}`
  - PUT `/api/push/settings` body `{minLevel: info|warn|critical}` -> 204
  - DELETE `/api/push/devices/:id` -> 204 / 404
- Table `push_subscriptions(id,user_id,endpoint,p256dh,auth,ua,created_at,last_ok_at,failures)`.
- Store (kv module id `core-push` = `PUSH_ID`): `min:<userId>` -> Level; default `warn`.
- Secret: module `core-push`, name `vapid` = JSON `{publicKey,privateKey}`.
- Allowed endpoint hosts: `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com` (https, port 443 only).
- Payload JSON `{title, body, url, tag}` <= 3000 bytes (`PAYLOAD_MAX_BYTES`); url must be <=300 chars else `/`. TTL 24 h; urgency high only for critical.

### Launcher (launcher/)
- `createLauncherFeature(deps)`: reads `<configDir>/launcher.yaml`; `start()` runs `adopt()` if apps exist; `stop()` -> `close()`.
- Routes (`secured` except stop):
  - GET `/api/launcher` -> `{apps: AppView[]}` (only apps the user may use)
  - GET `/api/launcher/:id/access` -> 204; 404 unknown, 403 not allowed (Caddy forward_auth target for `/apps/<id>/*` on the apps origin `https://<host>:${DASH_APPS_PORT:-8443}`; the dashboard origin 307-redirects `/apps/*` there; GET `/api/launcher` returns `appsPort`)
  - POST `/api/launcher/:id/start` -> 204 (no-op if starting/running/stopping)
  - POST `/api/launcher/:id/stop` -> 202 `{accepted:true}`; stop runs in background
- `AppView {id,name,icon,state,minimalMode,startedAt,timeoutSec,error,unitMayRun}`; state stopped|starting|running|stopping|failed; error timeout|start-failed|stop-failed|died.
- Stream: `stream.sendCore('launcher', {rev})` on each change; client refetches list.
- Audit actions: `launcher.start`, `launcher.stop` (detail `{app}`).
- Notifications (module `core`, level warn, dedupeKey `launcher:<id>:<kind>`, titleKey `launcher.timeout|startFailed|died|stopFailed`, vars `{name}`); `died` goes to all allowed users, others to `startedBy` (else all allowed).
- Scheduler: `scheduler.setMinimal(bool)` while any `minimalMode` app is starting/running/stopping/`unitMayRun`.
- launcher.yaml app fields: `id,name,icon,workdir,start,stop,port(1024-65535, !=8787),health,startTimeoutSec(5-900,def 90),user,memoryMax(def 1G),cpuQuota(def 150%),minimalMode,stripPrefix,allowedUsers[]` (matched case-insensitively against user handle or name; admins always allowed). Unit name `dashboard-app-<id>.service` (`unitName`). Service parse drops workdir/user/start/stop.
- `renderMain([yaml, outDir])`: exit 0 ok / 1 invalid (writes nothing) / 2 usage. Output: `units/`, `scripts/<id>.start.sh|stop.sh` (in `/usr/local/lib/dashboard-launcher`), `caddy/<id>.caddy`, `polkit/90-dashboard-launcher.rules`, `apps.tsv`. Templates in `deploy/launcher/` (`dashboard-app@.service.tmpl`, `caddy-apps.tmpl`, `90-dashboard-launcher.rules`); placeholders `@NAME@`.

### Links (links/)
- `Link {id,name,description,needs: (ModuleId|ModuleId[])[],defaultOn,options?: ZodObject (flat string/number/boolean),on:{[event]:(payload,ctx)},start?,changed?}`; `LinkContext {publish, notify, options, state{get,set}, now}`. Publishes as module `core`; notifies as `core`.
- Active = enabled (setting ?? defaultOn) && not tripped && each need installed+enabled+not failed+`setupRan` (checked per event). 5 consecutive handler errors (`MAX_CONSECUTIVE_ERRORS`) trips the link until restart + warn notification to admins (titleKey `links.tripped`, url `/settings/links`).
- Storage: kv module `core-links`: `link.<id>` = `{enabled?,options?}`, `state.<id>` = object. Read synchronously via prepared SQL on table `kv`.
- Routes (admin only): GET `/api/admin/links` -> `LinkStatus[]` `{id,name,description,needs,enabled,available,missing,tripped,fields,values}`; PUT `/api/admin/links` body `{id,enabled?,options?}` (strict; options validated strict) -> LinkStatus; audit `admin.links.update`.
- `createLinksFeature(deps, links=allLinks(deps))`; subscribes at construction (not start) so boot events are not lost; `deps.onModulesChanged` -> `registry.modulesChanged()`.
- Built-ins (id: needs; subscribes -> effect):
  - `sun-theme`: weather; `time.sun` -> `stream.sendCore('sun', sun)`, state `sun` replayed on start
  - `calendar-wled`: calendar,wled; `calendar.event.started` tag `wake` -> publish `wled.apply.request {target,preset}` (opts target='all', preset='Wake')
  - `outdoor-weather`: calendar,weather; `calendar.day.summary`+`weather.updated` -> info notify per event tagged `outdoor` (opt pollenLevel 0-5 def 4); state `days`,`weather`,`notified` (cap 200)
  - `timer-wled`: [clock|focus],wled; `timer.finished` -> `wled.apply.request {target, flash:true}`
  - `focus-wled`: focus,wled; `focus.phase` -> preset per phase (opts target,work,break,idle; empty = nothing)
  - `air-wled`: wled; `air.threshold` -> amber/red colour by worst level over sensors, `restore:true` when ok (opt target, empty = off); `changed` restores
  - `air-notify`: none; `air.threshold` non-ok -> notify everyone, 1 h per sensor+level, dedupeKey `links.air.<sensor>:<level>`
  - `offline-quiet`: network; `net.connectivity.changed` -> `deps.offline.set(since|null)`, resend snapshots needing internet, `scheduler.recover()` when online
  - `device-offline-notify`: none; `device.offline` -> warn to admins, 6 h per `kind:id`
  - `moon-calendar`: moon,calendar; `moon.updated` -> `pin.request {sourceKey,title,date,userIds}` once per window transition (opt onlyFull def true)
  - `chores-calendar`: todo,calendar; no events; writes calendar kv `showChores` (bool) on start/changed

### Backup (backup/, backup-cli.ts)
- CLI `backupMain(args, env, io)`: `create <stagingDir>` (prints file; writes `dashboard.sqlite`), `verify <file>` (prints `ok`, exit 1 on fail), `prune [--keep <name>]` (prints deleted), `prune-remote` (stdin names -> stdout names to delete), `notify <title> [body]`. Returns exit code. Shell half: `deploy/backup/backup.sh`.
- `createBackupCopy`: needs free >= (3*db + 2*blobs)*1.1 in backups dir; uses `db.backup` single step; integrity-checks the copy.
- Retention: names `dash-YYYYMMDDTHHMMSSZ.tar.zst[.age]`; local keeps newest per first 7 UTC days and 4 ISO weeks (+ newest and `--keep`); remote: delete >30 d old but always keep newest 7.
- `notifyAdmins`: direct insert into `notifications` (module `core`, level critical, dedupeKey `backup-failed`, 24 h dedupe per admin).
- Paths: `<dataDir>/dashboard.sqlite`, `<dataDir>/backups`, `<dataDir>/blobs`.

### Notifications (notifications.ts)
- `createNotifications(deps): NotificationsService {notify(moduleId,n), privileged(moduleId), registerNotificationSink(fn), api}`. `host.notifications` (privileged API) only for module ids in `PRIVILEGED` (`notifications`).
- `api`: `list(userId,{limit<=100,before,unreadOnly,moduleId})`, `markRead(userId, ids|'all')`, `unreadCount`, `getMutes`, `setMute(userId,moduleId,until|null)` (`until` ISO or `'forever'`).
- Routes: GET `/api/notifications?limit&before&unreadOnly` -> NotificationDto[]; POST `/api/notifications/read` body `{ids:'all'|string[<=500]}` -> 204 (any session user, CSRF on POST).
- Tables `notifications`, `notification_mutes(user_id,module_id,until)`. Retention 30 d: `purgeOldNotifications(db, now)`.
- Limits: title 200, body 2000, keys <=100 `[\w.-]`, vars <=10 (key<=64, value<=500, string|finite number). `safeUrl`: relative path only.
- On store (per target user, unmuted): stream `sendToUser(userId,{type:'notification',notification})`; bus event `notification.created` from `core` `{id,userId,moduleId,level,title,createdAt}`; each registered sink.
- Targets: all users, or `n.userIds`; module `core` skips grant check, others require `levelFor != 'none'`.
- Dedupe: same (module, dedupeKey, user) within 24 h updates the row, resets `read_at`, bumps `created_at`.

### Audit / secrets / csrf
- `createAudit(db, now)` -> `CoreSeam['audit']({userId,action,detail?,ip?})` into `audit_log(at,user_id,action,detail json,ip)`.
- `createSecretsFactory({db,key})(moduleId)` -> `{get,set,delete}` over table `secrets(module_id,name,nonce,ciphertext)`; name 1-100 chars, value <= 8192 bytes; AAD `<moduleId>\0<name>`. `loadSecretKey(config)`: `config.secretKeyFile`, 32 bytes; prod needs mode 0600/0640 and existing file; dev/test auto-creates.
- `secured(app, auth, method, url, handler(user, req))`: `auth.requireUser` (401) then CSRF for non-GET/HEAD (header `x-csrf` vs `request.session.csrf`, timing-safe, 403); handler `undefined` -> 204. `parseWith(schema, value, where='body')` -> 422 `invalid` `{in, issues}`.

### Config secrets & admin modules
- `declaredSecrets(manifest)` = `manifest.secrets` + config fields with `secret` widget (name = dotted path). `stripSecretPaths(config, schema)`, `hasVisibleConfig(schema)`, `migrateConfigSecrets(db, modules, logger)` (startup: moves plaintext from `module_state.config` into host.secrets unless one exists).
- Admin routes (all `secured`, role admin else 403):
  - GET `/api/admin/modules` -> `[{id,name,description,version,enabled,failed,levels,hasConfig,hasSecrets}]`
  - GET/PUT `/api/admin/modules/:id/config` (PUT validates with manifest config zod, strips secrets, keeps stored hidden fields, upserts `module_state.config`; audit `admin.module.config` keys only)
  - GET `/api/admin/modules/:id/secrets` -> `[{name,label,set}]`; PUT `.../secrets/:name` body `{value 1..8192}` -> `{name,set:true}` (audit `admin.module.secret.set`); DELETE -> `{name,set:false}` (`admin.module.secret.clear`); undeclared name = 404
  - PUT `/api/admin/modules/:id/enabled` body `{enabled}` -> `{id,enabled}`; audit `admin.module.enable|disable`; failed/unknown module = 404; setup failure = 500 `internal` "Module setup failed: ..."
- Enable/disable effects: `module_state.enabled`, `mod.enabled`, `scheduler.register`+`syncInstances`, stream `revoked` (on disable) and `layout` per affected page to page audience, `onModulesChanged`.

### Doctor (doctor.ts, doctor-probes.ts)
- `cli doctor [--json]` -> `doctorMain`; exit 1 if any FAIL. Check ids in order: service, health, disk, database, backup, certificate, jobs, memory, tailscale, firewall, updates. `THRESHOLDS`: diskFreeMin 0.15, backupMaxAgeHours 26, certMinDays 14, jobFailuresMax 5.
- Probe throws -> status per `Def.onError` (FAIL only for service/health/database; rest WARN).
- Probes: `systemctl is-active dashboard`, GET `127.0.0.1:<port>/api/health`, `statfs(dataDir)`, readonly `PRAGMA integrity_check`, newest of `*.sqlite` / `dash-*.tar.zst` in `<dataDir>/backups`, TLS handshake to `baseUrl`, `job_state.failures`, `systemctl show dashboard -p MemoryCurrent -p MemoryHigh`, `tailscale status --json`, ufw (env `DASH_DOCTOR_UFW_STATUS` from `deploy/doctor.sh` when not root), `apt-get -s upgrade` (`Inst` lines matching security).

## Flow
1. host.http fetch: parse URL -> strip caller headers (cookie, host, content-length, transfer-encoding, connection, accept-encoding) -> `checkUrl` -> cache lookup (GET, `ttlSec>0`; fresh row served; stale row with etag sends `if-none-match`) -> per hop: resolve DNS once (`all`, verbatim) -> `checkAddresses` (all) -> connect with pinned lookup, next address only after a connect-phase failure (servername kept for TLS) -> redirect? `decideRedirect` + re-`checkUrl`, scrub headers on origin change -> read body (gunzip/br/inflate, byte cap) -> write cache (200 only) -> shape by `as`. Total deadline `timeoutMs` aborts everything.
2. Notification: module `host.notify(n)` -> `notify(moduleId,n)` -> sanitize -> per target user in one transaction (mute -> stored as read, no delivery; dedupe update or insert) -> after commit: stream, bus `notification.created`, sinks (each isolated).
3. Push: sink -> skip if offline (`deps.offline.since()!==null`) -> per-user min level -> subscriptions for user; skip if user has a visible stream client -> build payload -> `vapid.keys()` -> per device re-check endpoint+keys -> web-push `generateRequestDetails` -> `host.http` POST (`rule:'host'`, manifest pinned to that single host, 15 s, 64 KB) -> 404/410 remove; 2xx `markOk`; other >=400 `markFailure` (remove at 5); no response = log, keep.
4. Launcher start: `lookup` (404/403) -> state `starting`, audit, `recomputeMinimal`, `changed()` -> `systemctl start` -> poll `probeLoopback` every 1 s until ok (`running`) or `startTimeoutSec` (`fail timeout` + stop unit). 15 s watch via `is-active` while anything starting/running -> `died` on inactive/failed.
5. Link event: bus `core` subscription -> `active(l)` -> handler(payload, ctx) -> success resets error count; throw increments, 5th trips.
6. Admin enable module: `requireAdmin` -> per-module promise chain -> `ensureSetUp` (setup with timeout, once) -> `apply`.
7. Backup (nightly, from shell): `backup create` -> tar/zstd/age/rsync in shell -> `backup prune --keep <new>` / `prune-remote` -> on failure `backup notify`.

## Invariants / gotchas
- host.http is the only module egress. The hostname is resolved once and the socket opens to the checked address (DNS rebinding guard); do not call `http.request` elsewhere. Sole exception: `launcher/index.ts:probeLoopback` (127.0.0.1, port from root-owned yaml).
- Bodies of HEAD/204/304 are never read. Set-cookie dropped from response headers. 304 with a stale row returns the cached row and extends expiry.
- Redirects: max 3, https->http forbidden, rule `host` forbids host change; 301/302/303 become body-less GET (HEAD stays HEAD); 307/308 keep method+body.
- Push uses `host.http` with a one-host manifest, not web-push's own sender; keys validated as real curve points. Failure counters only for HTTP >=400, never for network errors.
- Push never sent while a visible client is on the stream, nor while offline (not queued).
- Notification url must be a relative `/` path (not `//`, `/\`). `core` module id is exempt from grants. Sinks/stream/bus failures never throw into the caller.
- Secrets: ciphertext bound to (module, name); never log values; get on corrupt row throws generic `internal`. Config secrets never live in `module_state.config`; GET config strips them again.
- Launcher: only `dashboard-app-<id>.service` of configured ids may reach systemctl (`UNIT_RE` + id set); polkit rule lists the same units. Service never sees commands/workdir/user. Commands live in generated scripts, not ExecStart. `gen` counter drops stale async continuations. Adopted units are never stopped by a failing probe. Idle 15 s watch exists only while something runs (CPU budget).
- Forbidden workdirs: system trees, `/opt/dashboard`, `/var/lib/dashboard`, etc.; port 8787 reserved; users root/dashboard/caddy rejected.
- Links: must not import modules; they react to events by name only. Handlers are checked per event, so toggling takes effect immediately. Link options must stay flat string/number/boolean to render in the generated form. Time via `ctx.now()`.
- Backup retention counts existing archives, not the clock; future-stamped archives never take day/week slots. Online backup is one `db.backup` step with a huge progress value on purpose.
- Admin enable of a module disabled at boot runs `setup` first; a failed setup leaves it disabled and `failed`. Do not use `Stream.disconnectUser` for disable.
- All routes: session + CSRF through `secured`; stop route hand-rolls it to return 202.
- Time: injected `now`; ISO UTC strings in DB.

## Tests
- Run: `pnpm --filter @dash/server test` (vitest; or `pnpm --filter @dash/server exec vitest run test/core/<file>`).
- http: `http.guard.test.ts`, `http.cache.test.ts`, `http.limits.test.ts`, helper `http-env.ts` (local servers, `connect` hook, injected lookup).
- push: `test/core/push/{routes,sink}.test.ts`, `env.ts`. launcher: `test/core/launcher/{service,render}.test.ts`. links: `test/core/links/*.test.ts` per link + `registry.test.ts`, `routes.test.ts`, `env.ts`.
- Others: `notifications.test.ts`, `secrets.test.ts`, `admin-modules.test.ts`, `admin-secrets.test.ts`, `backup.test.ts`, `doctor.test.ts`; shared `helpers.ts`, `module-env.ts`, `fixtures/`. No live network; deterministic `now`; doctor uses injected probes.

## Extend here
- New built-in link: add `links/<id>.ts` exporting a `Link` (or factory taking `Pick<FeatureDeps,...>`), add it to `allLinks` in `links/index.ts`; use only event names from `@dash/contract`; add `test/core/links/<id>.test.ts` using `links/env.ts`.
- New doctor check: add a probe method to `DoctorProbes`, a `Def` in `DEFS` (set `onError`), real probe in `createProbes`; test with injected probes in `test/core/doctor.test.ts`.
- New push service host: edit `EXACT_HOSTS`/`SUFFIXES` in `push/subscriptions.ts`; test in `push/routes.test.ts`.
- New launcher app field: add to `fields` in `launcher/config.ts` (and `serviceApp` pick only if the server needs it), use in `render.ts` + template in `deploy/launcher/`; tests `launcher/render.test.ts`.
- New outbound rule or network policy change: edit `guard.ts` (`checkUrl`, `checkAddresses`) and the contract rule type; add cases to `http.guard.test.ts`.
- New privileged notification consumer: add module id to `PRIVILEGED` in `notifications.ts`; new delivery channel: `registerNotificationSink` as push does.
- New backup CLI command: add case in `backup-cli.ts`, logic in `backup/`; shell wiring in `deploy/backup/backup.sh`.
