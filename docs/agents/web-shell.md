# web-shell (apps/web: SPA entry, shell, lib, service worker)

Svelte 5 SPA (runes) that renders the signed-in dashboard: pages of tiles, detail panes, settings/admin, notifications, offline restore, PWA. No router library: URL state is hand-rolled via `history` (see Routing). Package `@dash/web`; paths below relative to `apps/web/` unless noted. Theme engine (`src/theme/**`) is a separate track and only touched here via seams.

## Files
| path | role |
|---|---|
| src/main.ts | imports app.css + register-sw, mounts `shell/App.svelte` on `#app` |
| src/register-sw.ts | PROD-only: on `load` calls `updater.register('/sw.js')` (external module, CSP) |
| src/sw.ts | Workbox SW: precache, navigation fallback `/index.html`, SWR `dash-assets`, SKIP_WAITING msg |
| src/sw-routing.ts | pure `routeKind`/`shouldHandle`/`NEVER_HANDLED` for SW |
| src/sw-push.ts | `registerPushHandlers`, `readPayload`, `safeAppPath` (push + notificationclick) |
| src/zod-shim.ts | `zod` alias target: `zod/v4` + `config({jitless:true})` (no eval under CSP) |
| src/app.css | fallback `--db-*` tokens, focus ring, reduced-motion |
| src/generated/ | gitignored; from `pnpm gen` (tools/gen-registry.ts): `modules.ts` (`clientModules`), `themes.ts` (`themes`) |
| src/lib/api.ts | fetch wrapper `api`, `moduleApi()`, `configureApi` |
| src/lib/admin-api.ts | zod schemas for admin/account routes + error predicates |
| src/lib/session.svelte.ts | `session` store (me, status, login/logout/refresh/clear) |
| src/lib/stream.svelte.ts | `stream` SSE client store, `createStream(deps)` |
| src/lib/pages.svelte.ts | `pages` store: list/current/editing, layout save, instance/page mutators |
| src/lib/offline.svelte.ts | `offline` store: last-known state per user in localStorage + restore |
| src/lib/page.svelte.ts | `page` store: open full module page and its params in the URL (`parsePage`) |
| src/lib/{users,narrow,locale-tick}.svelte.ts, revocation.ts | household names (`GET /users`), narrow-screen state, locale re-render tick, access revocation |
| src/shell/{PageHost,PageButtons,TabBar,Shortcuts}.svelte | full module page host, top-bar page buttons, phone tab bar, keyboard shortcuts |
| src/lib/notifications.svelte.ts | `notifications` store (bell items, toasts), `isSafeAppUrl` |
| src/lib/detail.svelte.ts | `detail` store: `?d=` pane URL state |
| src/lib/ui-state.svelte.ts | `settingsUi`, `catalogUi`, `settingsArea` (`?s=`), `SETTINGS_SECTIONS` |
| src/lib/host.ts | tile/detail host helpers: `loadClient`, `baseProps`, `grantLevel`, `lookupIcon`, `userFormat` |
| src/lib/i18n.ts | `t`, `interpolate`, `setLocaleStrings`, `setStringOverlay`, `lookupLocale` |
| src/lib/prefs.ts | `savePrefs`, `nextMode`, device-local theme/intensity memory |
| src/lib/grid.ts | pure layout math + `createGridController` over gridstack adapter |
| src/lib/schema-form.ts | zod object schema -> `FieldSpec[]` for generated settings forms |
| src/lib/push.ts | Web Push controller `createPush(env, http)`; `unsubscribeThisDevice` |
| src/lib/update.svelte.ts | `updater` (SW registration, "update available") |
| src/lib/ticker.svelte.ts | `ticker`: shared 30 s `now` for relative times |
| src/lib/qr.ts | dependency-free QR encoder `encodeQr`, `qrPath` (TOTP setup) |
| src/shell/App.svelte | root: session bootstrap, signed-in effects, login vs ThemeRoot+Shell |
| src/shell/Shell.svelte | signed-in layout: background, banners, TopBar, Pages, hosts, lazy SettingsArea |
| src/shell/Pages.svelte | loading/error/empty states; picks Grid (>=900px) or MobileStack; reports visible tiles |
| src/shell/Grid.svelte | desktop gridstack grid (lazy `loadGridstack`), drag/resize when editing |
| src/shell/MobileStack.svelte | mobile list by `sortForMobile`, swipe between pages |
| src/shell/TileSlot.svelte | one grid cell: TileHost + remove button (edit mode) + Confirm |
| src/shell/TileHost.svelte | tile frame: lazy client, theme override, error boundary, opens detail on click |
| src/shell/DetailHost.svelte | `?d=` pane: loads module `Detail`, renders in `Pane` |
| src/shell/PageTabs.svelte, TopBar.svelte, EditBar.svelte | page tabs, top bar (mode toggle, user menu), edit toolbar |
| src/shell/Catalog.svelte | add-module dialog (POST /instances) |
| src/shell/SettingsDialog.svelte | per-instance settings (schema-form from `manifest.settings`) |
| src/shell/SettingsArea.svelte | settings area; one lazy chunk per section; admin sections gated |
| src/shell/settings/*.svelte | Account, Appearance, PageManager, Push, Users, Grants, Modules, Links, About; settings.css |
| src/shell/SchemaForm.svelte | renders `FieldSpec[]` |
| src/shell/Launcher.svelte, launcher/{state.svelte.ts,AppLayer.svelte} | launcher apps list/store (`?app=`), full-screen iframe layer |
| src/shell/Notifications.svelte, NotificationToasts.svelte, notificationText.ts | bell menu, toasts, `titleOf`/`bodyOf` |
| src/shell/Login.svelte, LoginThemed.svelte | sign-in form (TOTP step), themed wrapper |
| src/shell/Banners.svelte, Confirm.svelte | offline/update banners; confirm dialog |
| public/ | manifest.webmanifest (hand-written), icons/*.png; scripts/gen-icons.mjs |
| vite.config.ts | zod alias, VitePWA injectManifest (`/sw.js` iife), dev proxy `/api`->127.0.0.1:8787 |
| test/shell/, test/theme/, test/fixtures/ | vitest+jsdom+msw; see Tests |

## Interfaces
Stores are singletons built by `createX(deps)` factories (DI of timers/history/api for tests); the singleton is exported under the plain name.

**api** (`lib/api.ts`): `api.get/post/put/patch/delete<T>(path, schema?)` -> prefix `/api`, `credentials:'same-origin'`; non-GET adds `X-CSRF: session.me.csrf`. Non-2xx -> parses `ErrorDto` -> `DashError(code,msg,details)` (unknown code -> `internal`); network failure -> `DashError('upstream')`; 204 -> undefined; with `schema` mismatch -> `DashError('internal')`. `unauthenticated` calls hook `session.clear()` (`configureApi` wired in session.svelte.ts). `moduleApi(moduleId, instanceId?)` -> `ModuleApi` over `/api/m/<id>/...`, sends `x-dash-instance`; `checkModulePath` rejects dot segments, `?#\`, control chars, encoded `. / \`, anything not under `/api/m/<id>/` (rejected promise, no request).

**Server routes the web calls** (levels enforced server-side): `/me` GET, `/me/prefs` PATCH, `/me/password` POST, `/me/totp/{setup,enable,disable}` POST, `/me/app-passwords` GET/POST/DELETE `/:id`, `/auth/login` `/auth/logout` POST, `/pages` GET/POST, `/pages/:id` PATCH/DELETE, `/pages/:id/layout` PUT `{items:[{id,layout,mobileOrder}]}`, `/instances` POST `{moduleId,pageId}`, `/instances/:id` PATCH `{settings}`/DELETE, `/stream` (SSE), `/stream/view` POST `{instanceIds}`, `/notifications?limit=20` GET, `/notifications/read` POST `{ids|'all'}`, `/launcher` GET, `/launcher/:id/{start,stop}` POST, `/push/key` GET, `/push/subscribe` POST, `/push/settings` GET/PUT, `/push/devices/:id` DELETE, `/health`, admin: `/admin/users` (GET/POST, PATCH/DELETE `/:id`), `/admin/grants` GET/PUT `{userId,moduleId,level}`, `/admin/modules` GET, `/admin/modules/:id/{enabled,config,secrets,secrets/:name}`, `/admin/links` GET/PUT. Response shapes: `@dash/contract` DTOs (PageDto, InstanceDto, MeDto, SnapshotDto, NotificationDto, StreamEvent) + `admin-api.ts` (`AdminUser`, `AdminModule`, `AdminSecret`, `GrantRow`, `AppPassword`, `CreatedAppPassword`, `TotpSetup`, `Health`; `isForbidden`, `isWrongPassword` = forbidden+`details.reason==='wrong_password'`).

**session**: `me: MeDto|null`, `status: 'loading'|'signedOut'|'signedIn'`; `refresh()` (401 -> signedOut, other errors rethrown), `login(name,pw,totp?)`, `logout()` (drops push device first, <=2 s, then POST), `clear()`. `setMe` connects/disconnects `stream`.

**stream** (`/api/stream` EventSource): `snapshots: Record<InstanceId,Snapshot>`, `status: 'connecting'|'live'|'offline'`, `connect/disconnect`, `setVisible(ids)`, `setInstanceModules(map)`, `on(type, fn)->unsub`. Event types (contract `StreamEvent`): `snapshot{snapshot}`, `notification{notification}`, `layout{pageId}`, `revoked{moduleId}`, `ping{at}`.

**pages**: `list, status('idle'|'loading'|'ready'|'error'), currentId, current, editing`; `load, reload(pageId?), select(id), next/prev, saveLayout, addInstance, replaceInstance, removeInstance, replacePage, addPage, removePage, restore, setEditing, clear`. Consts `SAVE_DEBOUNCE_MS=500`.

**i18n**: `t(key, fallback, vars?)` (type `Translate` from contract): overlay (theme strings via `setStringOverlay`) -> locale (`setLocaleStrings`) -> fallback; `{var}` interpolation, unknown vars kept. Key prefixes in use: `app.`, `shell.`, `pages.`, `tile.`, `topbar.`, `mode.`, `edit.`, `banner.`, `login.`, `settings.`, `module.<id>.name|description`. Notification text: `titleKey/bodyKey` + `vars` via `titleOf/bodyOf`.

**host.ts**: `baseProps(instance, mode, isOwner)` -> `{data, updatedAt, stale, settings, level, mode, isOwner, instanceId, api: moduleApi(...), t, locale, timeZone}` (level = `edit` only if grant is `edit`, else `view`). Tile gets also `size`, `openDetail(params?)`; Detail gets `params`, `close`. TileHost/DetailHost `setContext` for `T_CONTEXT_KEY`, `ICONS_CONTEXT_KEY` (also `@dash/ui` `T_KEY`/`ICONS_KEY`), read `THEME_CONTEXT_KEY` (`ThemeSeam`: `mode`, `id`, `tileFor(moduleId,size)`, `icon(name)`).

**localStorage / sessionStorage keys**: `dash:offline:v1:<userId>` and `dash:offline:last-user` (local), `dash:last-theme`, `dash:intensity`, `dash.push.device`.

## Routing (URL is state; no router)
| URL | owner | notes |
|---|---|---|
| `/p/<pageId>` | `pages` (`PAGE_PATH`) | `select` pushState; unknown/missing id -> first page via replaceState; popstate resyncs |
| `?d=<instanceId>&dp.<k>=<v>` | `detail` | `open` pushes (replaces if already open); `close` = `history.back()` only if this session pushed, else replace; `drop()` removes unseen id |
| `?p=<moduleId>&pp.<k>=<v>` | `page` | full module page: `Shell` renders `PageHost` instead of `Pages`, data from the `m:<id>` snapshot; needs `manifest.page` and a grant |
| `?s=<section>` | `settingsArea` | sections: account, appearance, pages, push, users, grants, modules, links, about; admin-only: users, grants, modules, links |
| `?app=<id>` | `launcherStore` | full-screen iframe layer; closes with replaceState |
Server SPA fallback (`apps/server/src/core/static.ts` not-found handler) serves `index.html` for any GET/HEAD outside `/api`, `/dav`, `/.well-known`, `/apps` (so `/p/*` works when `dist` exists). Query/hash preserved across page switches.

## Flow
1. Boot: `main.ts` -> `App.svelte` onMount: `setUserIntensityOverride(loadIntensityOverride())`, `session.refresh()`. Failure (server unreachable) -> `offline.restore()` else `failed` login screen.
2. `App` effect on `session.status`: signedIn (and not `offline.restored`) -> `pages.load()`, `notifications.start()`, `offline.start()`; signedOut -> `pages.clear()`, `notifications.clear()`, `offline.clear()`.
3. Render: loading -> status text; signedOut -> `LoginThemed`; signedIn -> `ThemeRoot > Shell` (Shell stores last theme via `rememberTheme`, binds `sceneEnv.bindSnapshots` to first weather/moon snapshot data, lazy-imports `SettingsArea` when `settingsArea.open`).
4. Tiles: `Pages` chooses Grid (`matchMedia('(min-width: 900px)')`) or MobileStack; an IntersectionObserver over `[data-instance-id]` -> `stream.setVisible(ids)` (debounced 250 ms, max 200) -> `POST /stream/view`, repeated every 30 s while visible; hidden tab posts `[]`.
5. Tile load: `TileHost` requires `grantLevel!==null`; `loadClient(entry)` dynamic-imports `entry.load()`; theme `tileFor()` override resolved separately (latest resolve wins, failure falls back to module tile); props from `baseProps` + `stream.snapshots[instance.id]`; error boundary offers retry; frame click (not on interactive elements, no text selection, drag <5 px) opens detail if `client.detail !== false` and not editing.
6. Stream: SSE `open()` -> watchdog 60 s without message -> reconnect; `onerror` -> backoff `min(30 s, 1 s*2^n)` jittered 0.5-1.0; first valid event => `live`, snapshot ids listed as `pending`; a `ping` after the initial burst deletes snapshots (non `core:`) the server did not resend; `revoked{moduleId}` deletes snapshots of that module's instances (via `setInstanceModules`); `online`/visibility regain reconnect. Invalid messages dropped (logged once).
7. Layout edit (owner only, `pages.editing`): gridstack change -> `clampLayout` against manifest `tile.min/max` -> `pages.saveLayout` (optimistic, merged per page, 500 ms debounce, one PUT in flight per page). Remote `layout{pageId}` event -> `reload(pageId)`, deferred while editing/saving; failed save -> refetch when idle.
8. Add/remove tile: Catalog POST `/instances` -> `pages.addInstance`; TileSlot DELETE -> `pages.removeInstance` (drops unsent layout for it). Catalog lists only modules with a `view|edit` grant; `multiInstance:false` modules already on an owned page are `taken`.
9. Offline: `offline.start()` marks dirty on stream `snapshot`/`layout`, writes `{v:1,pages,snapshots}` to localStorage (per user) at most every 10 s + on `pagehide` (cap 2 MB, largest snapshots dropped first; `core:*` snapshots never stored). `restore()` fabricates a view-only placeholder user (grants derived from stored tiles, csrf `''`), marks snapshots stale, retries `session.refresh()` every 15 s and on `online`; success sets `restored=false` and App re-loads everything. `Banners` shows "Offline - showing last data" when `stream.status==='offline'`.
10. SW update: `updater` tracks waiting worker (only when a controller exists); Banners button -> `apply()` posts `{type:'SKIP_WAITING'}`; `controllerchange` reloads once.
11. Push: SW `push` -> `readPayload` (malformed -> generic notification, browsers revoke silent push) -> `showNotification`; click focuses an existing same-origin window and navigates to `safeAppPath(url)` unless `/`.
12. Settings area: `settingsArea.show(section)` pushes one entry (later calls replace); `SettingsArea` filters sections by `session.me.role==='admin'`, non-admin on admin URL falls back to `account`; each section `import()`ed lazily.

## Invariants / gotchas
- CSP: no inline scripts, no eval. Any `import 'zod'` MUST go through `zod-shim.ts` (vite alias `^zod$`); do not import `zod` inside the shim. SW registered from external module only.
- SW never handles `/api`, `/dav`, `/.well-known`, `/apps` (`NEVER_HANDLED`); only `GET` same-origin navigations (-> precached `/index.html`) and `/assets/*` (SWR cache `dash-assets`). Build config: injectManifest, `rollupFormat:'iife'`, precache `**/*.{js,css,html}`, manifest, `icons/*.png`, max 2 MB/file; `assetsInlineLimit:0` (no data: fonts/images; CSP).
- Client-side hiding is cosmetic: owner-only/edit-only checks (`canConfigure`, `saveLayout` owner check, admin sections) are mirrored by server enforcement; never rely on them.
- Module client code only via `loadClient`; modules never imported statically (per-module chunk budget < 60 KB gzip; settings sections and gridstack are lazy chunks too). Shell JS < 150 KB gzip.
- All user text through `t(key, fallback)`; `t` is also injected into modules (`props.t`) so themes can override module strings.
- `ModuleApi` path guard is security-relevant; keep `checkModulePath` strict. GOTCHA for module code: a `?`/`#` in the path rejects the call client-side with no request (`invalid`, message says to use the query argument). `get`/`delete` take `query` as 2nd arg (encoded via `URLSearchParams`); post/put/patch send a body. Never concatenate query strings.
- Stores read `window`/`history` at import time (`pages`, `detail`, `settingsArea`): tests construct fresh instances with `createX(deps)` or call `.sync()`/`.clear()`.
- `pages.apply` keeps local copy of pages with pending/saving layout so refetches do not clobber edits; `clear()` bumps `generation` so in-flight saves are ignored after sign-out.
- Stream `snapshots` for `core:*` ids (e.g. `core:launcher`) are shell-level, not tied to instances; they survive `ping` pruning and are excluded from offline storage. Launcher store refetches `/launcher` when `core:launcher` changes.
- Offline state holds no csrf/user data/notifications; cleared on sign-out. `localStorage` access always try/catch (private mode).
- Time: display uses `userFormat()` (user prefs `locale`/`timeZone`, else browser); `ticker.now` is the only clock for relative times (30 s, paused when hidden). Tests inject clocks.
- `logout()` unsubscribes Web Push before the session ends (only loads push code if `dash.push.device` is set).
- Notification links followed in-app only if `isSafeAppUrl` (relative `/...`, not `//`, no control chars); SW uses `safeAppPath`.
- Module authors: `dp.*` params come from the URL (null-prototype object, any string): validate them. The error boundary around a tile/detail does not catch async rejections inside a module (handle them in module code).
- a11y: selected page tab has `aria-controls="pages-panel"` (the `role=tabpanel` page div in Pages); tile error-boundary Retry drops a failing theme override and renders the module tile.
- a11y: Pane focus returns to opener (`detail.returnTo` when opened via frame click); `data-no-swipe`, `data-no-open`, `data-focus-fallback` attributes are behavioural hooks.
- `src/generated/**` is not committed: run `pnpm gen` before dev/test/typecheck.

## Tests
- `pnpm --filter @dash/web test` (vitest, jsdom, `resolve.conditions:['browser']`, include `test/**/*.test.ts`); typecheck `pnpm --filter @dash/web typecheck` (svelte-check).
- `test/setup.ts`: shared MSW `server` (`onUnhandledRequest:'error'`); afterEach cleanup + `session.clear()`. No live network.
- `test/shell/*.test.ts`: api, stream (+reconnect), pages, grid, tilehost, edit, offline, sw, push, notifications, launcher, login, account, admin, appearance, links-settings, settings-area, schema-form, pane, qr, tokens, topbar. Helpers: `helpers.ts` (`makeMe`, `signIn`, `errorResponse`), `pageFixtures.ts`, `streamHelpers.ts`, `ClickTile.svelte`.
- `test/theme/*` belongs to the theme track (engine, i18n, env, intensity, css-pipeline, mode, background, theme-root); fixtures `test/theme/fixtures/`.
- `test/fixtures/`: fake registries (`registry.ts`, `editRegistry.ts`), tile/detail components (GoodTile, ThrowTile, OverrideTile, Both, Detail, CustomSettings), `EditShell.svelte`, `themeSeam.svelte.ts`, `dialog.ts`, `control.ts`.
- Pattern: inject fake `EventSource`, timers, `random`, `history`, `location` into `createStream/createPages/createOffline/createNotifications/createDetail/createTicker`; components take `modules`, `matchMedia`, `observerFactory`, `gridFactory`, `loadGrid`, `engine`, `update`, `status` props to bypass generated registries and browser APIs.

## Extend here
- New settings section: add id to `SETTINGS_SECTIONS` (lib/ui-state.svelte.ts), a `LOADERS` + `NAMES` entry in shell/SettingsArea.svelte, `shell/settings/<X>.svelte`; add to `ADMIN` if admin-only; schema/DTO in `lib/admin-api.ts`; test in `test/shell/`.
- New API call: use `api.<verb>(path, zodSchema)` from a store/component; add DTO schema in contract (shared, orchestrator) or `admin-api.ts`; msw handler in test.
- New stream event type: add to contract `StreamEvent` (orchestrator), handle in `stream.svelte.ts onMessage` switch if state changes, else just `stream.on(type, fn)` from the consuming store.
- New URL-state param: copy `createDetail`/`createSettingsArea` pattern (factory with injected history/location/window, popstate sync, `pushed` flag).
- New tile prop for modules: contract types first, then `baseProps` (host.ts) and `TileHost.tileProps`/`DetailHost`.
- New string: `t('prefix.key', 'English fallback', vars?)` plus a German entry in `apps/web/src/lib/locales/de.ts` (loaded on demand by `apps/web/src/lib/i18n.ts`; `tools/i18n-completeness.test.ts` checks both directions).
- SW behaviour: pure logic in `sw-routing.ts`/`sw-push.ts`, wiring in `sw.ts`; test in `test/shell/sw.test.ts`/`push.test.ts`. Remember SW is a built artifact (vite-plugin-pwa), absent in dev (`devOptions.enabled:false`).
- New shell chrome component: render in `Shell.svelte`; use `@dash/ui` primitives and `--db-*` tokens with fallbacks; keep it lazy if it is not needed on first paint.
