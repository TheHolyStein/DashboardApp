# Changelog

All notable changes. The format follows Keep a Changelog; versions follow semver once `v1.0.0` is tagged (plan 09, R6).

## [Unreleased]

### Productivity, practical and fun modules
- Pomodoro: customizable per-user timer with presets, task labels, synthesized sounds, daily goal, streak and stats.
- Productivity: kanban (full page), goals, time tracking with CSV export, private journal, Eisenhower matrix, reading tracker, breathing exercises.
- Practical: bills, plants, maintenance, utility meters, expense splitting, water intake, reusable checklists. Due bills, plants, maintenance tasks and kanban cards show up in the calendar.
- Fun: decider (dice, coin, lists, fair rotation), daily sudoku, game scoreboard, polls, household pet, question of the day.

### Kitchen follow-ups
- Pantry module: household stock with the `pantry.stock` query.
- Basket subtracts pantry stock, offers "Buy anyway", and puts ticked items into the pantry.
- Recipes: leftovers and planned nutrition totals in the planner.
- German UI locale, loaded on demand for `de*` users.
- Briefing lists todos and meals of the day from the `dated.items` query.
- Deferred fixes: recipe import cleans up its image on failure and has a node budget; calendar shows a hint when the people filter hides everything; range picker error uses declared tokens; stocks price alerts can be deleted; the planner takes its clock from `PageProps.now`.
- Performance tooling: `tools/perf/` (proxy baseline script, load test, process sampler, bundle sizes) and `docs/ops/release-checklist.md`.

### Base build
Everything built under plans 01 to 09. Contract version: 5.

### Foundations (plan 01)
- `@dash/contract`: ids, module manifest, host services, server/client shapes, event catalog, theme manifest and design tokens, API DTOs. Contract v2 (instance-scoped routes, `setup`/`teardown`, snapshot pusher, ids), v3 (`host.paths`, locale/time zone props), v4 (theme seams), v5.
- `@dash/module-kit`: `defineManifest/Server/Client/Theme`, mock host and router, and the server, client and theme contract suites with negative fixtures.
- Registry generator, `pnpm new:module`, `pnpm new:theme` scaffolds, lint-enforced import boundaries, Date ban in module server code.

### Server core and auth (plan 02)
- Fastify + SQLite (WAL) single process on 127.0.0.1: migrations with crash safety, module loader, per-module scoped DB, host factory, router with enforced `view`/`edit` levels and CSRF.
- Scheduler (view-gated jobs, backoff, recovery spread), `host.http` with allow-list, SSRF guard, limits and cache, `host.store`, AES-GCM `host.secrets`, typed event bus, snapshots and SSE stream.
- Pages, instances, notifications, admin module API.
- Auth: argon2id users, cookie sessions, login rate limiting and lockout, roles and per-module grants, TOTP, app passwords, audit log.
- Web shell: sign-in, live stream with reconnect, pages, tabs and grid with mobile stack, tile host with error boundary, detail pane, generated settings forms, edit mode and module catalog, top bar, settings and admin screens, PWA.
- Deploy: `install.sh`, systemd units, Caddy over Tailscale, firewall, SSH hardening, `doctor`, operations guides.
- Theme engine: loading, tokens, day/night policy (day, night, system, sun), background host and intensity governor, default theme.

### Modules
- Wave 1 (plan 04): `clock`, `todo` (repeating chores with rotation), `weather`, `calendar` (local calendars, sharing, recurrence, conflict detection, subscriptions, event commands, reminders, day summary), `briefing`, `notifications`, `links`.
- Wave 2 (plan 05): `network` (probes, outages, device scan, unknown-device alerts), `pings`, `server-health`, `nas`, `wled`.
- Wave 3 (plan 06): `github`, `moon`, `stocks`, `habits`, `notes`, `countdowns`, `rss`, `daily`, `focus`.

### Themes (plan 07)
- Contract v4 theme seams, canvas scene runner, stricter theme suite, shared themed tile parts, scene stills tool.
- Themes `space`, `gloomy` and `medieval`: tokens, chrome, voice, icons, clock faces, four scenes each, tile overrides.

### Cross-cutting (plan 08)
- Link framework and the eleven built-in links; offline state on tiles; scheduler recovery.
- CalDAV server (discovery, REPORTs with sync tokens, GET/PUT/DELETE with preconditions) and an optional read-only Chores calendar.
- Web Push (subscriptions, VAPID keys, delivery) and notification settings.
- App launcher (config, units, Caddy and polkit generation, service and API, top-bar menu and app layer, minimal mode).
- Nightly backup with encrypted off-box copy and restore.

### Release hardening (plan 09)
- Security review resolutions: lint ban on raw network and process APIs in modules, secrets never in logs (asserted), CalDAV lockout keyed on name and address.
- Simplification pass over the modules (shared helpers, no nested ternaries).
- Accessibility and end-to-end suites (axe, permissions, themes in day and night, desktop and phone).
- Theme validator hardening (CSS `url()` escapes, `xml:base`), chart range fixes.
- Documentation: `README.md`, module and theme guides with verified walkthroughs, generated contract reference (`docs/dev/contract.md`, `pnpm gen:contract-docs`), ops guides re-checked against the scripts.
- `pnpm seed:demo`: demo data (2 users, 500 events, 300 todos, 30 days of samples) for the device baseline.

### Kitchen, full pages and module queries
- Contract: query catalog (`dated.items`, `shopping.needs`), manifest `provides`/`queries`/`page`, `ModuleServer.answer`, `host.query`, events `query.changed`, `basket.add.request`, `basket.remove.request`, todo list `day`, `PageProps` and `ModuleClient.page`. Contract version stays 5.
- Shell: full module pages at `?p=<id>` with top-bar buttons, bottom tab bar under 900 px (Home, More); `@dash/ui` gains `ChecklistRow`, `TagChip`/`TagPicker`, `RangePicker`, `UserChip`, `CalendarItem`; `@dash/module-kit/food` (units, ingredient parser, categories, merge).
- New modules `recipes` (recipes, tags, URL import, weekly meal plan) and `basket` (needs from planned meals plus manual items, per-trip ticks, recipe on/off, By aisle / By recipe).
- `todo`: day list, sub-items with progress, dated items for the calendar, shopping list handed over to the basket (store mode removed).
- `calendar`: full page, todos and meals drawn among events, creator chips, kind and user filters, tick todos in place; `#shopping` feeds the basket.
- End-to-end suite `e2e/kitchen.spec.ts` (desktop and 400 px phone); `pnpm seed:demo` adds recipes, a meal plan and basket items.

### Known gaps
- Device-only checks are still open: performance baseline (R4), restore drill, fresh-install and update rehearsals (R6).
- `pnpm check` does not yet include a bundle-budget script.
- Recipe import is not covered end to end against a real page: the SSRF guard refuses private addresses, so the e2e test answers the import call in the browser.
