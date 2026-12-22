# Home Dashboard

A modular, themeable, multi-user home dashboard for a headless home server (built for a Fujitsu Futro S7010), reached
from phones and PCs over Tailscale. One TypeScript pnpm monorepo: a single Node 24 process (Fastify + SQLite) hosts
self-contained modules (calendar with CalDAV, todos, weather, clock, network and NAS health, RSS, notes and more);
a Svelte SPA renders user-defined pages of tiles; themes are self-contained folders that restyle everything. Modules
talk only through a typed event bus, and the server binds `127.0.0.1` behind Caddy on the tailnet.

## Themes

Six themes ship: `default`, `space`, `gloomy`, `medieval`, `hundred-acre`, `middle-earth`, each with day and night mode and animated backgrounds that
degrade to still images.

| Space | Gloomy | Medieval |
|---|---|---|
| ![Space, night](docs/themes/space/nebula-night-desktop.jpg) | ![Gloomy, night](docs/themes/gloomy/moor-night-desktop.jpg) | ![Medieval, day](docs/themes/medieval/hall-day-desktop.jpg) |

More views (phone and desktop, day and night) are in `docs/themes/`.

<!-- TODO: add real device screenshots (the Futro, phone over Tailscale) once the baseline run (plan 09, R4) is done. -->

## Quick start (development)

Requirements: Node 24, pnpm 12.

```sh
pnpm install
DASH_PASSWORD='a-long-password' pnpm dev:admin --name Admin   # once: creates an admin in ./.data
pnpm dev                                                      # server on 127.0.0.1:8787, Vite on http://localhost:5173
```

Open the Vite URL; it proxies `/api` to the server. Data lives in `./.data`. Want a full-looking instance instead of
an empty one? Seed demo data (2 users, all modules, 500 events, 300 todos, 30 days of samples) into `./.data` before the
first `pnpm dev` (it refuses a directory that already holds a database unless `--force`):

```sh
pnpm seed:demo .data    # sign in as "Demo Admin" or "Demo Member", password "demo-password-1234"
pnpm dev
```

| Command | Does |
|---|---|
| `pnpm check` | lint (incl. import boundaries) + typecheck + unit tests |
| `pnpm test` | unit tests only; `pnpm --filter @dash/module-<id> test` for one module |
| `pnpm build` | production build of server and web |
| `pnpm e2e` | Playwright end-to-end against the production build (`pnpm exec playwright install chromium` once) |
| `pnpm gen` | regenerate module and theme registries (runs automatically before dev, lint, test, build) |
| `pnpm new:module <id>` / `pnpm new:theme <id>` | scaffold from template |
| `pnpm gen:contract-docs` | regenerate `docs/dev/contract.md` |

## Link map

| I want to... | Read |
|---|---|
| install it on the Futro | [docs/ops/setup-guide.md](docs/ops/setup-guide.md) |
| update, roll back | [docs/ops/update-and-rollback.md](docs/ops/update-and-rollback.md) |
| back up and restore | [docs/ops/backup-restore.md](docs/ops/backup-restore.md) |
| add a second person | [docs/ops/second-person.md](docs/ops/second-person.md) |
| sync a phone calendar (CalDAV) | [docs/ops/calendar-sync.md](docs/ops/calendar-sync.md) |
| run other apps from the dashboard | [docs/ops/launcher.md](docs/ops/launcher.md) |
| fix something (`doctor` explained) | [docs/ops/troubleshooting.md](docs/ops/troubleshooting.md) |
| write a module | [docs/dev/module-guide.md](docs/dev/module-guide.md) |
| write a theme | [docs/dev/theme-guide.md](docs/dev/theme-guide.md) |
| look up manifest, host services, events | [docs/dev/contract.md](docs/dev/contract.md) (generated) |
| orient in the code (compressed) | [docs/agents/README.md](docs/agents/README.md) |
| understand the design | [docs/superpowers/specs/](docs/superpowers/specs/) and [plans](docs/superpowers/plans/) |
| see what changed | [CHANGELOG.md](CHANGELOG.md) |

`CLAUDE.md` holds the global constraints (import boundaries, no remote code, secrets, time, performance budgets,
accessibility) that every change must respect.

## End-to-end tests

`pnpm e2e` builds first if `apps/server/dist` or `apps/web/dist` is missing (run `pnpm build` yourself after code
changes), starts the built server on a free port with a temporary data directory and tears it down afterwards. It is not
part of `pnpm check`. `DASH_THEME_SHOTS=1 pnpm e2e` refreshes the screenshots in `docs/themes/`.
