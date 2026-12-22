# server auth

Users, cookie sessions, roles, per-module view/edit grants, login rate limiting, TOTP, CalDAV app passwords. Implements `AuthSeam` (`apps/server/src/seams.ts`) for core. Area root: `apps/server/src/auth/`.

## Files

| path | role |
|---|---|
| index.ts | `createAuth(core, opts)`: wires everything, returns `Auth` (AuthSeam + extras) |
| plugin.ts | Fastify plugin `dash-auth`: onRequest session hook, login/logout/me/prefs routes |
| sessions.ts | Session create/resolve/delete/purge, cookie helpers, TTL constants |
| users.ts | argon2id hash/verify, `createUser`, lookups, prefs, password rules |
| grants.ts | Effective-level resolution, `setGrant`, change listeners, `/api/admin/grants` routes |
| admin.ts | `/api/admin/users*`, `POST /api/me/password`, `checkOwnPassword`, last-admin guard |
| totp.ts | TOTP crypto (AES-256-GCM secrets), `/api/me/totp/*` routes |
| app-passwords.ts | CalDAV app passwords (Basic auth), `/api/me/app-passwords*` routes |
| ratelimit.ts | SQLite login limiter (reserve/recordSuccess/release), `clientIp` |
| schema.ts | Drizzle docs of tables (SQL is `apps/server/drizzle/0003/0004/0005`) |
| cli.ts | `user:create`; also dispatches `doctor`, `backup`, `launcher:render` |
| register-ts.ts | Node loader hook mapping `./x.js` to `./x.ts` for `pnpm cli` |
| test/auth/ (apps/server/test/auth) | vitest: login, admin, grants, totp, ratelimit, app-passwords, env.ts helper |

## Interfaces

### AuthSeam (seams.ts)
`plugin`, `requireUser(req): SessionUser` (throws `unauthenticated`), `levelFor(userId, moduleId): 'none'|'view'|'edit'`, `verifyAppPassword(basicHeader, clientIp?): SessionUser|null`, `onGrantsChanged(cb(userId,moduleId,level))`, `listUsers()`. `SessionUser = {id,name,handle,role:'admin'|'member'}`.
`Auth` adds: `loginLimiter`, `grants`, `applyUserChange(userId, mutate)`, `removeUserGrants`.
`CreateAuthOptions`: `now`, `hooks.onUserCreated`, `modules()` (REQUIRED in practice: without it every level is `none`, admins too), `login` hooks, `verifyPassword`, `secretKey`, `verifyAppPasswordHash`.
Other exports from index.ts: `purgeExpiredSessions(db, now)`, all of users.ts, `clientIp`, `createLoginLimiter`.
`req.user: SessionUser|null` (Fastify decoration), `req.session: {csrf}|null`. CSRF helpers live in `core/csrf.ts` (`requireCsrf`, `csrfOk`, `parseWith`, `secured`).

### Routes (session cookie `dash_sid`; "csrf" = non-GET needs header `X-CSRF`)
| method path | who | notes |
|---|---|---|
| GET /api/users | user | `[{id,name}]` of enabled users, for owner pickers |
| POST /api/auth/login | public | JSON only (Content-Type check); body `{name,password,totp?}`; returns `Me`, sets cookie. 401 generic "Invalid name or password"; 429 + `Retry-After`; 422 `{totpRequired:true}` details when code needed |
| POST /api/auth/logout | user+csrf | deletes session, clears cookie, 204 |
| GET /api/me | user | `Me`: id,name,handle,role,grants{moduleId:level},csrf,totpEnabled,prefs |
| PATCH /api/me/prefs | user+csrf | strict partial: theme (id regex), modePolicy day/night/system/sun, locale, timeZone (Intl-validated) |
| POST /api/me/password | user+csrf | `{current,next}`; checks own pw via limiter; kills all OTHER sessions; 204 |
| GET /api/admin/users | admin | list DTOs (no hashes) |
| POST /api/admin/users | admin+csrf | `{name,password,role}` -> 201 |
| PATCH /api/admin/users/:id | admin+csrf | strict: name, role, disabled, password, resetTotp:true; DTO back |
| DELETE /api/admin/users/:id | admin+csrf | 204; removes grants, sessions, app_passwords, push_subscriptions |
| GET /api/admin/grants | admin | `GrantRow[]` `{userId,moduleId,level}` stored (non-admin) rows |
| PUT /api/admin/grants | admin+csrf | `{userId,moduleId,level none/view/edit}` -> 204 |
| POST /api/me/totp/setup | user+csrf | -> `{otpauthUrl,secret}`; 409 if already enabled |
| POST /api/me/totp/enable | user+csrf | `{code}`; 422 invalid code; 409 no setup pending |
| POST /api/me/totp/disable | user+csrf | `{password}` (own-password check) |
| GET/POST /api/me/app-passwords, DELETE .../:id | user (+csrf non-GET) | POST `{label}` -> 201 `{id,label,password}` shown once, dashed 4-char groups; max 10 per user; scope always `caldav` |

Error mapping (`@dash/contract` errors.ts): unauthenticated 401, forbidden 403, invalid 422, conflict, not_found, rate_limited 429.

### Audit actions written
`auth.login.success|failure`, `auth.logout`, `auth.lockout`, `auth.totp.enable|disable|reset|unreadable`, `auth.app_password.create|delete`, `grant.change`, `user.create|update|disable|enable|delete|password.reset|password.change`.

### DB tables (users, sessions, app_passwords, grants, login_attempts; migrations drizzle/0003_auth.sql, 0004_login_lockout.sql, 0005_auth_totp_apppw.sql)
- users: id, name (unique NOCASE), handle (unique lower), role, password_hash, totp_secret_enc, totp_last_step, prefs (json), disabled, created_at
- sessions: id_hash (sha256 of cookie), user_id, csrf, created_at, last_seen_at, expires_at, ua, ip
- grants: PK (user_id, module_id), level
- app_passwords: id, user_id, label, hash, selector (first 8 chars), scope, created_at, last_used_at
- login_attempts: key, count, window_start, locked_until, lock_level, last_failure_at

### Config/secrets
Server secret key via `loadSecretKey(core.config)` (`core/secrets.ts`, `config.secretKeyFile`) derives the TOTP AES key (HKDF info `dash-totp-v1`, AAD = userId). CLI env: `DASH_PASSWORD`.

### Jobs (wired in core/compose.ts `housekeeping`)
`purgeExpiredSessions(db, at)` and `auth.loginLimiter.purge(at)`.

## Flow

### Request auth
1. `onRequest` hook (plugin.ts): read `dash_sid` cookie -> `resolveSession` -> sets `req.user` + `req.session.csrf`.
2. Route code calls `auth.requireUser(req)` (401 if null), `requireCsrf(req)` for mutations.
3. Module routes (`core/modules/router.ts` `mountModule`): `requireUser` -> `requireAvailable` -> `resolveLevel` = `auth.levelFor` (`none` -> 403) -> if route `opts.level==='edit'` and level!=='edit' -> 403 -> `requireCsrf` -> instance check -> zod validate -> handler. Unknown paths under `/api/m/<id>/*` go through the same gate then 404.
4. `rootMounts` with `mount.auth==='appPassword'` (allowlist `ROOT_MOUNT_ALLOW`): `auth.verifyAppPassword(Authorization)`, 401 + `WWW-Authenticate: Basic`, no CSRF; else session + CSRF.
5. Other core users of `levelFor`: `core/pages.ts`, `instances.ts` (403), `notifications.ts`, `stream.ts` (filters events by level, subscribes `auth.onGrantsChanged` to cut live access).

### Login
1. Content-Type must be application/json. `preCheck`: `loginLimiter.reserve([ip:<ip>, user:<name>])` counts the attempt BEFORE password work; locked -> 429.
2. Find user (trimmed name, case-insensitive); disabled/unknown -> verify against a dummy argon2 hash (timing equalisation).
3. `onResult`: if password ok and TOTP enabled -> unreadable secret = fail closed; no code -> `release` ticket + 422 totpRequired; wrong/replayed code -> generic 401. Then `recordSuccess` (clears `user:` key, refunds ip count; refuses if locked meanwhile).
4. A session cookie presented with the login request is deleted (fixation), then `createSession` (32-byte random sid, cookie value only; DB stores sha256), audit, `Set-Cookie`, return `Me`.

### Effective level (`grants.ts resolve`)
role null (unknown/disabled user) or module unknown -> `none`; admin -> `edit`; member -> stored row, else the module's `manifest.defaultLevel`, else `none`, clamped to `manifest.levels` (edit falls back to view if module lacks edit; view on edit-only module -> none). For a module with a `defaultLevel`, `none` is stored as a row, since deleting the row would restore the default.

### User mutation
`applyUserChange(id, mutate)`: snapshot levels for all modules -> `mutate()` + refresh role cache -> fire `onGrantsChanged` for every changed module. Use for create/role/disable/enable/delete.

## Invariants / gotchas
- Cookie: `dash_sid; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=180d`. Idle expiry 30d, absolute 180d, `last_seen_at` touched at most per 60s, max 20 sessions per user (oldest dropped).
- Disabled user: sessions treated absent; PATCH disable/password change deletes their sessions; disable also deletes `push_subscriptions`.
- Role cache (in index.ts) is authoritative for `levelFor`; stored grants also cached in memory (`grants.ts` Map). Any user change MUST go through `applyUserChange` or caches/listeners go stale. After SQL delete call `forgetUserGrants`.
- Admin grants rows are rejected ("Admins always have edit access"); admins always `edit`.
- Last enabled admin cannot be demoted/disabled/deleted (`guardLastAdmin`, 409, inside transaction).
- `levelFor` fails closed when `opts.modules` missing; `compose.ts` passes only non-failed modules.
- Login failures never distinguish unknown user / bad pw / bad TOTP / disabled. Name limiter key truncated to 64 chars, lowercase.
- Limiter: 5 failures in 15 min window locks key 15 min * 2^level (cap 24h); level decays after 24h; keys `ip:`, `user:`, `user:#pw-<id>` (own-password checks) are counted before verifying: always `release`/`recordSuccess` the ticket. App passwords use `app:<name>@<ip>` with `check` before and `recordFailure` after a failed attempt, no ticket.
- `clientIp`: socket peer, but if peer is loopback (Caddy) use the LAST `X-Forwarded-For` entry if valid IP (`[v6]:port` and `v4:port` forms are stripped). Server binds 127.0.0.1 only, so effectively always via Caddy; Caddy replaces XFF with `{remote_host}`.
- TOTP secret stored as `pending:`/`active:` + base32, encrypted; state `unreadable` counts as enabled (fail closed); admin `resetTotp` is the recovery. Replay blocked via `totp_last_step`. Enabling needs a matching code.
- App passwords: 24 base32 chars (selector = first 8), argon2 hash, sync verify with 10-min in-memory digest cache, global cap of 30 unknown-name attempts/min (over cap: null, no argon2, no limiter row; applies only to unknown names or selectors, a known user with the right app password is never refused by it) (`dropUser` on role/disable/delete), `last_used_at` touched per 60s. Basic username = user name. Only valid on `rootMounts` with `auth:'appPassword'`; never works for `/api` session routes.
- Passwords: min 12, max 256 (admin create/patch body allows up to 1024 at zod then `validatePassword` rejects >256). argon2id 19456 KiB, t=2, p=1 (`@node-rs/argon2`).
- Use `host.now()`-style injected `now` everywhere; do not call `Date.now()`. IDs via `uuidv7(now)`.
- `/api/auth/login` requires JSON Content-Type to defeat simple cross-site form posts.
- `requireAdmin` in admin.ts checks CSRF; the GET admin routes do not need it.

### Caddy interplay
- Caddyfile (`deploy/caddy/Caddyfile.tmpl`): all traffic proxied to 127.0.0.1:${DASH_PORT} with `X-Forwarded-For {remote_host}`; `Forwarded` stripped. Auth itself is done by the app, not Caddy.
- Launcher apps (`deploy/launcher/caddy-apps.tmpl`): `forward_auth` to `GET /api/launcher/<id>/access` (`core/launcher/routes.ts`, via `secured`): 204 allowed, 401 no session, 403 not allowed, 404 unknown. Caddy strips `dash_sid` cookie and Authorization before the upstream, and renames `Set-Cookie dash_sid` from the app. Note `secured` also enforces CSRF only for non-GET, so GET access check needs just the session cookie.
- CalDAV: `/.well-known/caldav` redirects to `/dav/`; auth via app passwords (Basic), not forward_auth.

## Tests
- `apps/server/test/auth/`: login, admin, grants, totp, ratelimit, app-passwords (`*.test.ts`); helper `env.ts` (`makeAuthEnv()` builder: real `buildApp` + `createAuth`, mutable `clock`, `addUser(name, role)`, `login(name)` returning cookie + csrf, `PASSWORD='correct horse battery'`).
- Run: `pnpm --filter @dash/server test` (add a path filter, e.g. `test/auth`). Use `verifyPassword`/`verifyAppPasswordHash` options to avoid slow argon2 / count calls. Inject `secretKey` for TOTP tests.

## Extend here
- New auth route: add in the relevant file (admin.ts for admin, plugin.ts for session), start with `requireUserFrom(req)`, `requireCsrf(req)` for non-GET, `parseWith(zodSchema, body)`, audit with `clientIp(req)`. Add test in `test/auth/`.
- New user mutation: wrap the SQL in `ctx.applyUserChange(id, () => db.transaction(...).immediate())`; delete sessions if credentials/status change; call `appPasswords.dropUser(id)` if role/status changes.
- New table: new migration in `apps/server/drizzle/` (not editing old ones) and document in `schema.ts`; cascade deletes in the DELETE user route.
- New login check (e.g. extra factor): extend `LoginHooks.onResult` in index.ts; respect the ticket (release for prompts, failure counts otherwise).
- New permission semantics: change `resolve` in grants.ts only; callers consume `levelFor`. Module route level is declared per route (`opts.level`), enforced in `core/modules/router.ts`.
- New app-password scope: schema scope column is free text but selects hard-code `'caldav'`; update `selectRow` and the route.
- New CLI command: add branch in `cli.ts main()`; run via `pnpm --filter @dash/server cli <cmd>`.
