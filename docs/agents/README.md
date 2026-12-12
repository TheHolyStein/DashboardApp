# Agent docs: start here

Compressed reference for coding agents. Read this file, then ONLY the doc(s) for the area you touch. Each doc has the same sections: Files, Interfaces, Flow, Invariants/gotchas, Tests, Extend here. Docs describe code as of `feature/kitchen` (2026-12-11); the code wins on any conflict. Fix a doc in the same change when you change what it describes.

Rules that apply everywhere: root `CLAUDE.md` (constraints, ownership table, commands). Full design: `docs/superpowers/specs/2026-11-12-home-dashboard-design.md`.

## Architecture in 15 lines
- One Node 24 process `apps/server` (Fastify + SQLite/WAL, binds 127.0.0.1) + Svelte SPA `apps/web`, served same-origin. Reached over Tailscale; Caddy in front (`deploy/`).
- Boot: `main.ts start` -> `loadConfig` -> `openDb` -> `migrateCore` -> `compose()` (auth, bus, snapshots, notifications, module loader, stream, scheduler, features links/launcher/push) -> `buildApp` -> listen -> scheduler + features start.
- Modules (`modules/<id>`) = manifest (`@dash/contract`) + server (`jobs`, `routes`, `on` bus handlers, `migrations`, `setup/teardown`) + client (Tile/Detail/Settings Svelte). Loaded from generated registry (`pnpm gen`).
- A module only sees `host: HostServices`: `store` (kv, blob, scoped `db` limited to `m_<id>_*` tables), `http.fetch` (manifest `outbound` allow-list, SSRF guard), `secrets`, `bus`, `push`, `notify`, `config`, `instances`, `users`, `log`, `now`.
- Module HTTP: `/api/m/<id>/*`; gate = session -> module available -> grant level -> route level (`view|edit`) -> CSRF (`X-CSRF`) on non-GET -> instance header `x-dash-instance` -> zod -> handler. Errors `DashError(code)` -> `{error:{code,message}}`.
- Data to clients: module calls `host.push(instanceId|null, data)` -> `snapshots` table -> SSE `GET /api/stream` to viewers with access. No global revision counter; reconnect replays current snapshots. Some modules keep their own rev/epoch for optimistic UI.
- Jobs: `manifest.jobs` (`always|whenViewed`, `per module|instance`), one-timer scheduler, backoff, job failure marks snapshot stale.
- Bus: typed events in `packages/contract/src/events.ts`; publish/subscribe must be declared in the manifest; delivery async, failures isolated.
- Auth: sessions + CSRF, roles + per-module grants, TOTP, app passwords (CalDAV). Themes: self-contained `themes/<id>` (tokens, day/night, backgrounds, clock faces, string overrides).

## Map
| Need to... | Read |
|---|---|
| write/change a module, use host API, events, contract tests | `packages.md` then `modules/<id>.md` |
| boot, loader, HTTP gate, snapshots/SSE, scheduler, core tables | `server-core.md` |
| outbound http, Web Push, launcher, links, backup, notifications, audit, secrets, doctor | `server-platform.md` |
| login, sessions, roles/grants, TOTP, app passwords, Caddy forward_auth | `server-auth.md` |
| SPA shell, pages/grid, stream client, offline/SW, i18n `t()`, admin UI | `web-shell.md` |
| theme engine, the 4 themes, new theme | `themes.md` |
| scripts, lint boundaries, CI, e2e, deploy/systemd/Caddy, backups ops | `tooling-deploy.md` |

## Modules (`modules/<id>.md`)
| id | What |
|---|---|
| briefing | day summary tile (greeting, next event, due todos, weather, alerts); consumes other modules' events |
| basket | shared shopping basket: needs from `shopping.needs` providers + manual items, pantry stock subtracted ("At home"), per-trip ticks and recipe on/off; full page |
| pantry | shared household stock (qty, unit, best-before); provides `pantry.stock`, bulk add via `POST /items/bulk`; full page |
| calendar | local calendars + ICS subscriptions, recurrence (RRULE guard + patched ical.js), reminders, CalDAV server; full page that also draws `dated.items` (todos, meals); largest module |
| clock | time zones, per-user timers, world clocks, next event |
| countdowns | countdowns and birthdays per owner |
| daily | quote / photo / artwork of the day (images re-encoded server-side) |
| focus | per-user focus/pomodoro timer, server-owned state |
| github | repo of the day from GitHub search, sanitised README |
| habits | daily habit checkboxes, streaks, heatmap in owner TZ |
| links | stateless icon grid of links (settings only) |
| moon | moon phase/rise/set, optional tides |
| nas | Synology DSM health/volumes/disks (SNMP adapter unwired) |
| network | connectivity, outages, speed tests, LAN devices + unknown-device alerts |
| notes | shared or private note boards, mentions |
| notifications | notification centre over core notifications (privileged host) |
| pings | admin-configured HTTP up/down checks, uptime |
| recipes | recipe database (manual or URL import), tags, meal plan; provides `dated.items` and `shopping.needs`; full page |
| rss | RSS/Atom/RDF feeds, sanitised, per-user read state |
| server-health | host CPU/mem/temp/disk history + warnings |
| stocks | Finnhub quotes, per-user price alerts |
| todo | household lists (day/week/month/deadline/chores), sub-items, repeating chores with rotation; provides `dated.items` |
| weather | Open-Meteo forecast, rain, pollen, AQI |
| wled | WLED boards/groups, effects, scenes |

## Cross-module queries and full pages
- **Queries** (`packages/contract/src/queries.ts`): a catalog next to the events (`dated.items`, `shopping.needs`, `pantry.stock`; each with zod `args` and `result`). A module lists names it answers in manifest `provides` and implements `ModuleServer.answer`; modules that ask list them in `queries` and call `host.query(name, args, {as: userId})` -> `{items: [... & {source}], failed: moduleId[]}`. Core fans out in-process to all enabled providers in parallel (2 s timeout each), validates results against the result schema, drops providers the user has no grant for, and lists failing ones in `failed`. Providers apply their own visibility rules for `ctx.userId` (the contract suite case `queryPrivacy` checks nothing hidden leaks). Providers publish `query.changed {name, source}` when data behind a query changes; askers subscribe and refresh.
- **Pages**: manifest `page: {order, title, icon}` + `ModuleClient.page` (`PageProps` = detail-like props plus `params`, `navigate(params)`, `users`). The shell renders it full-width at `?p=<moduleId>` with params as `pp.<key>=<value>`; top-bar buttons wide, bottom tab bar (Home first, "More") under 900 px; a page is available only with manifest `page` and a grant. Page data comes from the module-wide stream snapshot `m:<id>`; module code calls its own routes via `api`/`page.call`.
- Shared UI for these: `ChecklistRow`, `TagChip`/`TagPicker`, `RangePicker`, `UserChip`, `CalendarItem` in `@dash/ui`; food helpers (`parseIngredient`, `scale`, `guessCategory`, `normalizeUnit`, `mergeNeeds`) in `@dash/module-kit/food`. Details: `packages.md`, `web-shell.md`.

## Typical recipes
- New module: `pnpm new:module <id>` -> edit `modules/<id>/manifest.ts`, `server/index.ts`, `client/*` -> `pnpm gen` -> `pnpm --filter @dash/module-<id> test` (module-kit server/client contract suites must pass) -> `pnpm check`. Details: `packages.md` "Extend here".
- New bus event / host capability / contract change: shared files, orchestrator only; bump `CONTRACT_VERSION` per `packages.md`; add a `docs/contract-changes/` entry.
- Before push: reproduce CI in a fresh clone with `CI=true` and an empty pnpm store (`tooling-deploy.md`).

## Known gaps (code vs. stated rules)
- `CLAUDE.md` says `pnpm check` includes a bundle budget; root `check` is only `lint && typecheck && test`, and no budget script exists.
- `modules/network/README.md` says "no raw sockets", but `sys.ts` opens a TCP connect to the gateway.
- `modules/todo/README.md` says snapshots include the owner's private items; `server/snapshot.ts` sends shared items only.
- No `docs/contract-changes/` entry for contract v5.
- svelte-check is not wired per module; Svelte files are covered only by render tests.
