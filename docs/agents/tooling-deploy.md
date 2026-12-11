# Tooling, build, CI, deploy

Root scripts, registry generation, scaffolding, lint boundaries, Vitest/Playwright config, CI, and the Debian deploy kit (install, systemd, Caddy, backup, launcher, bats). Ops prose lives in `docs/ops/` (linked below, not repeated).

## Files

Paths relative to repo root.

| Path | Role |
|---|---|
| `package.json` | Root scripts; engines node >=22.18; packageManager pnpm@12.18.0 |
| `pnpm-workspace.yaml` | Workspaces `apps/* packages/* modules/* themes/*`; `allowBuilds` (esbuild false, msw false); `patchedDependencies` |
| `patches/ical.js@2.2.1.patch` | Caps RecurIterator loops (200 yr ahead; no endless loop on never-matching filters) |
| `tsconfig.base.json`, `tsconfig.json` | Shared TS config; root `tsc --noEmit -p tsconfig.json` |
| `eslint.config.js` | Flat config: typed TS, svelte, boundaries, Date ban in module server |
| `vitest.config.ts` | Projects: inline `tools` + globs `apps/* packages/* modules/* themes/*` |
| `playwright.config.ts` | E2E: chromium only, 1 worker, 30 s timeout, html+list reporters |
| `tools/dev.ts` | `pnpm dev`: server (node --watch) + vite, prefixed logs |
| `tools/gen-registry.ts` | Generates server/web module + theme registries; exports `generate`, `ID_RE`, `REPO_ROOT` |
| `tools/new-module.ts` | `scaffold(rootDir, kind, id)`, `newModule`, `titleFromId` |
| `tools/new-theme.ts` | `newTheme` -> `scaffold(...,'theme',...)` |
| `tools/theme-stills.ts` | `node tools/theme-stills.ts <theme> [scene...]`: renders `background/<id>-day.webp`/`-night.webp` via esbuild + Playwright Chromium (max 150 KB each, 1600x1000) |
| `tools/fixture-resolver.cjs` | eslint import resolver for lint fixtures whose targets do not exist |
| `tools/lint-fixtures/*` | `bad-module-import.ts`, `bad-theme-kit-import.ts`, `ok-theme-test-kit-import.ts`, `svelte-type-signature.svelte` (excluded from `pnpm lint`) |
| `tools/templates/module/**` | Module scaffold (manifest, server/index, client Tile/Detail/index, fixtures/tile.json, tests/{client,routes,server}.test.ts, vitest.config, tsconfig, env.d.ts, README) |
| `tools/templates/theme/**` | Theme scaffold (theme.ts, tokens.css, background/Plain.svelte+plain.webp, clock/Digital.svelte, tests/theme.test.ts, ...) |
| `tools/*.test.ts` | `boundaries`, `gen-registry`, `new-module`, `theme-rules` (see Tests) |
| `e2e/global-setup.ts` | Builds if dist missing, creates users, boots prod server on free port |
| `e2e/fixtures.ts` | `test` with `problems`, `ADMIN`, `MEMBER`, `signIn`, `signOut`, `addClock`, `clockTile`, `expectNoProblems` |
| `e2e/smoke.spec.ts` | 11 tests: auth, theme/mode, catalog, pages, member perms, CSP/headers, SW, PWA manifest, background, grid drag/resize, detail dialog focus trap |
| `e2e/clock.spec.ts` | Clock tile add/seconds/pane/timer |
| `e2e/themes.spec.ts` | Per theme (space, gloomy, medieval): all tiles day/night desktop+phone |
| `e2e/tsconfig.json` | e2e typecheck config |
| `.github/workflows/ci.yml` | Single job `check` on push + pull_request |
| `config/launcher.example.yaml` | Example `/etc/dashboard/launcher.yaml` (`apps: []`, commented entry) |
| `deploy/install.sh` | Ordered idempotent root installer; sources `lib/*.sh` |
| `deploy/lib/*.sh` | `checks packages node users-dirs secret build backup migrate services launcher nightly-backup health admin` + `common` (wrappers, `DASH_DRY_RUN`, `rp`) + `net` |
| `deploy/doctor.sh` | Read-only health check; runs `apps/server/dist/cli.js doctor` as `dashboard` (logic in `apps/server/src/core/doctor.ts`) |
| `deploy/ufw.sh` | Firewall: `--dry-run --yes --force --lan <cidr>`; refuses to cut off SSH |
| `deploy/ssh/60-dashboard.conf` | sshd drop-in: no passwords, no root |
| `deploy/tailscale-acl.example.jsonc` | Example ACL |
| `deploy/systemd/*` | `dashboard.service`, `dashboard-backup.{service,timer}`, `dashboard-netscan.{socket,service}`, `caddy-dashboard.conf` |
| `deploy/caddy/Caddyfile.tmpl` | Rendered to `/etc/caddy/Caddyfile` |
| `deploy/backup/` | `backup.sh`, `restore.sh`, `env.sh`, `backup.env.example` |
| `deploy/launcher/` | `gen-units.sh`, `dashboard-app@.service.tmpl`, `caddy-apps.tmpl`, `90-dashboard-launcher.rules` (polkit) |
| `deploy/test/` | bats: `install`, `install-update`, `units`, `caddy`, `launcher`, `backup`; `helpers.bash`; `Dockerfile` |
| `docs/ops/` | Owner guides (below) |

## Interfaces

### Root scripts (`package.json`)

| Script | Does |
|---|---|
| `dev` | `node tools/dev.ts` (predev: `pnpm gen`) |
| `gen` | `node tools/gen-registry.ts` |
| `lint` | `eslint . --ignore-pattern tools/lint-fixtures` (prelint: gen) |
| `typecheck` | `pnpm -r --if-present typecheck && tsc --noEmit -p tsconfig.json` (pretypecheck: gen) |
| `test` | `vitest run` (pretest: gen) |
| `check` | `pnpm lint && pnpm typecheck && pnpm test` |
| `build` | `pnpm -r --if-present build` (prebuild: gen) |
| `e2e` | `playwright test` |
| `new:module <id>` / `new:theme <id>` | scaffold |
| `dev:admin` | CLI `user:create --role admin` via `apps/server/src/auth/cli.ts` with `register-ts.ts` |

All `pre*` hooks run `pnpm gen`, so registries exist before lint/typecheck/test/build.

### `pnpm dev` (`tools/dev.ts`)
- Env: `NODE_ENV=development`, `DASH_DATA_DIR=./.data`, `DASH_CONFIG_DIR=./.data/config`, `DASH_PORT=8787`.
- Server: `node --experimental-transform-types --import apps/server/src/auth/register-ts.ts --watch-path apps/server/src,packages/contract/src,packages/module-kit/src apps/server/src/main.ts`. Web: `apps/web/node_modules/vite/bin/vite.js`.
- Either child dying stops the other; 5 s then SIGKILL of process groups.

### Registry generation (`tools/gen-registry.ts`)
- Scans `modules/*` and `themes/*` (skips `_*` and non-dirs), reads `package.json` only, never imports module code.
- Rules (exit 1 with messages): package name must start `@dash/module-` / `@dash/theme-`; id = rest; folder name == id and matches `ID_RE`; no duplicate ids; module needs `manifest.ts`, `server/index.ts`, `client/index.ts`, theme needs `theme.ts`. `ID_RE = /^[a-z][a-z0-9-]{1,31}$/` (test asserts equal to contract's).
- Theme display name from `package.json` `dash.name`, else id.
- Writes (gitignored, header "GENERATED ... Do not edit"):
  - `apps/server/src/generated/modules.ts`: `serverModules: Array<() => Promise<{default: ModuleServer}>>` importing `modules/<id>/server/index.js`.
  - `apps/web/src/generated/modules.ts`: `clientModules: Record<ModuleId,{manifest, load}>` (manifest static import from `modules/<id>/manifest.js`; client lazy from `client/index.js`). Ident `m_<id with - as _>`.
  - `apps/web/src/generated/themes.ts`: `themes: Record<ThemeId,{load, meta:{id,name}}>` from `themes/<id>/theme.js`.
- Programmatic: `generate(rootDir): {exitCode: 0|1, messages}`.

### Scaffolding
- `pnpm new:module <id>` / `pnpm new:theme <id>`: validates `ID_RE`, refuses if `modules|themes/<id>` exists, `cpSync` of `tools/templates/<kind>`, replaces in all non-binary files `__ID__`, `__NAME__` (title-cased id), `__TABLE_PREFIX__` (`m_<id_>_`), runs `generate` (on failure removes the new folder). Prints "next: run `pnpm install`" (needed to link the package).
- Folders starting `_` are ignored by the generator.

### ESLint (`eslint.config.js`)
- Ignores: node_modules, dist, .data, .svelte-kit, coverage, playwright-report, `.superpowers`, `.claude`, `generated`, `tools/templates`.
- `boundaries/dependencies` (new object syntax, default disallow), element types (first match wins): `app` (apps/*), `contract`, `module-kit-test` (packages/module-kit/test), `module-kit`, `ui` (other packages/*), `module` (modules/*, capture id), `theme-test` (themes/*/tests, themes/*/vitest.config.ts), `theme` (themes/*).
  - app -> app, contract, module-kit, ui, module, theme
  - contract -> contract; module-kit -> module-kit, contract; ui -> ui, contract
  - module -> contract, module-kit, ui, same-id module only
  - theme -> contract, ui, same-id theme only
  - theme-test -> contract, ui, module-kit, same-id theme
  - module-kit-test -> module-kit, contract, ui, theme (kit self-tests use the default theme). Test files are NOT exempt: module tests are boundary-checked.
- `modules/*/server/**/*.ts`: `no-restricted-syntax` bans any `Date.now` reference (also `Date['now']`), `new Date()` with no args, `Date()`, and `globalThis.Date` ("use host.now()").
- Svelte: `@typescript-eslint/no-unused-vars` replaces base rule (fixes function-type param names).
- Resolvers: `eslint-import-resolver-typescript` + `tools/fixture-resolver.cjs`.
- Fixture elements in config stand in for module `aaa`/theme `aaa` files; edit both config and fixtures together.

### Vitest (`vitest.config.ts`)
- `passWithNoTests: true`. Project `tools` (`tools/**/*.test.ts`, excludes `tools/templates`, `fileParallelism:false`), others via per-package configs (`apps/*`, `packages/*`, `modules/*`, `themes/*`).

### Playwright (`playwright.config.ts`, `e2e/`)
- Runs against production build: `globalSetup` runs `pnpm build` only if `apps/server/dist/main.js` or `apps/web/dist/index.html` is missing (a stale dist is reused: rebuild manually after changes).
- Setup: temp dir with `data/`, `config/`, random 32-byte `secret.key`; env `NODE_ENV=production`, `DASH_DATA_DIR`, `DASH_CONFIG_DIR`, `DASH_SECRET_KEY_FILE`, `DASH_PORT=<free>`; creates users via `node apps/server/dist/cli.js user:create --name --role` with `DASH_PASSWORD`; waits for `/api/health` (30 s); sets `E2E_BASE_URL`. Teardown SIGTERM, deletes temp.
- Users: `ADMIN e2e-admin`, `MEMBER e2e-member`.
- `expectNoProblems` fails on console errors (except the 401 from `/api/me` before sign-in), page errors, CSP violations.
- `DASH_THEME_SHOTS=1` writes screenshots to `docs/themes/<id>/`. One theme: `pnpm e2e --grep theme:<id>`. Themes list is hard-coded in `e2e/themes.spec.ts` `THEMES` (scenes + title); tiles in `TILES` use `modules/<id>/fixtures/tile.json`.
- Tests use `Date.now()` of the real clock (e2e only).

### Env vars (deploy and tooling)
`DASH_DATA_DIR`, `DASH_CONFIG_DIR`, `DASH_PORT` (default 8787), `DASH_SECRET_KEY_FILE`, `DASH_PASSWORD` (CLI user:create), `DASH_ROOT` (deploy path prefix, test seam), `DASH_DRY_RUN=1` (print mutating commands), `DASH_TS_HOSTNAME`/`DASH_TS_ADDR` (override Tailscale detection), `DASH_HEALTH_TIMEOUT` (s, default 30), `DASH_ENV_FILE` (doctor), `DASH_BACKUP_ENV`, `DASH_BACKUP_CLI`, `DASH_BACKUP_OFFBOX_TIMEOUT` (default 3600), `NODE_OPTIONS=--max-old-space-size=1536` set for the build in `install.sh`.

### Deploy layout
- Code `/opt/dashboard` (root-owned), data `/var/lib/dashboard`, config `/etc/dashboard` (`env`, `secret.key`, `launcher.yaml`, `backup.env`). User `dashboard`, no login.
- `dashboard.service`: `ExecStart=/usr/bin/node apps/server/dist/main.js`, `EnvironmentFile=/etc/dashboard/env`, `MemoryHigh=300M`/`MemoryMax=400M`, strict sandbox (`ProtectSystem=strict`, `ReadWritePaths=/var/lib/dashboard`, no MemoryDenyWriteExecute, no IPAddressDeny).
- `dashboard-backup.timer`: 03:30 + up to 15 min random, `Persistent=true`.
- Caddy (`Caddyfile.tmpl`, only `${TS_HOSTNAME} ${TS_BIND_ADDR} ${DASH_PORT} ${APPS_PORT}` substituted): `admin off` (use `systemctl restart caddy`), TLS via `get_certificate tailscale`, binds Tailscale address only, `X-Forwarded-For {remote_host}` set once, `/api/stream` unbuffered (`flush_interval -1`, excluded from compression), `request_body max_size 25MB`, `/.well-known/caldav` -> `/dav/`, second site `${TS_HOSTNAME}:${APPS_PORT}` (default 8443, env `DASH_APPS_PORT`) is the launcher apps origin and alone imports `/etc/caddy/dashboard-apps/*.caddy` (forward_auth + `dash_sid` stripping, nosniff, Referrer-Policy); the dashboard site 307-redirects `/apps/*` there and adds `frame-src` for it; `ufw.sh` opens the apps port on tailscale0 only, one `handle_errors` block (502 text for apps and dashboard).
- Launcher (`config/launcher.example.yaml`): per app `id name icon workdir start stop port health startTimeoutSec user memoryMax cpuQuota minimalMode stripPrefix allowedUsers`. `install.sh` validates via `node apps/server/dist/cli.js launcher:render` before any unit/Caddy/firewall change, then `deploy/launcher/gen-units.sh` writes units, start scripts, Caddy snippets, polkit rule `/etc/polkit-1/rules.d/90-dashboard-launcher.rules`.
- Backup: archive `backups/dash-<UTC>.tar.zst` (DB + blobs, never `secret.key`); with `BACKUP_TARGET` (`rsync` | `path`) also age-encrypted (`BACKUP_AGE_RECIPIENT`, `BACKUP_RSYNC_DEST`, `BACKUP_SSH_KEY`, `BACKUP_KNOWN_HOSTS`, `BACKUP_MOUNT_PATH` + marker `.dashboard-backup-target`). Failure notifies admins via `dash_cli notify`. `restore.sh [--identity <age id>] <archive>`: root, stages in the parent of the data dir, moves old data to `dashboard-pre-restore-<stamp>/`, never deletes.

## Flow

### `install.sh` (idempotent; flags `--no-firewall --allow-audit --yes --rebuild`)
1. checks (root, Debian >=12, amd64/arm64, >=2 GB disk, >=1 GB RAM, Tailscale up) -> 2. apt packages + unattended-upgrades -> 3. Node 24 (NodeSource, pinned key) + corepack -> 4. user/dirs -> 5. `secret.key` and `env` (written once, never overwritten; modes fixed to `root:dashboard 0640`) -> 6. `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm rebuild better-sqlite3 @node-rs/argon2 sharp`, `pnpm audit --prod --audit-level high` -> 7. `pnpm build` -> 8. DB backup `pre-<version>-<prev rev>-<ts>.{sqlite,rev}` (renamed `*.done.*` after success; rollback block printed on failure) -> 9. migrations happen on server start -> 10. validate launcher, units, backup timer, Caddyfile render+validate, tailscale certs, SSH drop-in, `ufw.sh` -> 11. restart changed units, wait for `http://127.0.0.1:8787/api/health` -> 12. prompt first admin if none -> 13. summary.
Steps 6-9 skipped when checkout equals deployed revision (unless `--rebuild`). Full detail: `deploy/README.md`.

### CI (`.github/workflows/ci.yml`)
checkout@v7 -> pnpm/action-setup@v6 -> setup-node@v7 (node 24, `cache: pnpm`) -> `pnpm install --frozen-lockfile` -> `pnpm check` -> `pnpm build`. No e2e, no bats, no bundle-budget step in CI.

### Update
`git pull` in `/opt/dashboard`, run `install.sh` (see `docs/ops/update-and-rollback.md`).

## Invariants / gotchas

- Bundle budget: CLAUDE.md lists "bundle budget" under `pnpm check` and gzip limits (shell < 150 KB, module chunk < 60 KB), but the root `check` script is only lint + typecheck + test. No budget-check script exists in `tools/`; `.github/workflows/` has none. Do not assume it is enforced; do not claim it is.
- CI vs local: gitignored `src/generated/*` and a warm pnpm cache hide failures; `CI=true` makes pnpm default to frozen lockfile. Before pushing, reproduce in a fresh clone: `CI=true`, empty `npm_config_store_dir` and `npm_config_cache_dir`, then `pnpm install --frozen-lockfile && pnpm check && pnpm build`. Then `gh run watch`.
- `tools/new-module.test.ts` scaffolds `zz-scaffold-test` / `zz-scaffold-theme`, runs `pnpm install --prefer-offline --no-frozen-lockfile` (needed because linking changes the lockfile and CI=true would freeze), runs their tests, and in `afterAll` restores `pnpm-lock.yaml`, reinstalls offline frozen, regenerates registries. Timeout 240 s. Interrupted run can leave stray `modules/zz-*` / `themes/zz-*` dirs and a modified lockfile: remove and `git checkout pnpm-lock.yaml`.
- `tools` vitest project runs files serially (`fileParallelism:false`) because they touch the shared tree.
- Import boundaries live in the eslint config; `tools/templates/**` is lint-ignored, `tools/lint-fixtures/**` is excluded from `pnpm lint` and linted only by `tools/boundaries.test.ts`.
- `pnpm-workspace.yaml` `allowBuilds`: `esbuild` and `msw` false (no postinstall); `install.sh` rebuilds only `better-sqlite3 @node-rs/argon2 sharp`. A new native dependency needs adding there and in `deploy/lib/build.sh`/`packages.sh` flow. Patched dep `ical.js@2.2.1`: bumping the version requires renaming key and patch file and regenerating the patch.
- Generated registries are not committed; after adding/removing a module or theme run `pnpm gen` (hooks do it) and `pnpm install` to link a new package.
- Caddy `admin off`: reload does not work, restart. Only one `handle_errors` block (Caddy 2.6 on Debian 13).
- Server binds 127.0.0.1; Caddy is the only listener on the Tailscale address. Do not widen.
- Deploy scripts honour `DASH_ROOT` and `DASH_DRY_RUN`; new mutating commands must go through the `common.sh` wrappers or tests (fake root) will touch the real system.
- `secret.key` is never in backups, snapshots or logs.
- Locally without a container only `bash -n deploy/install.sh deploy/ufw.sh deploy/lib/*.sh` and `deploy/ufw.sh --dry-run --lan 192.168.1.0/24` are safe.
- Items verifiable only on the device (systemd-analyze score <= 2.5, real certs, restore drill) are listed in `deploy/README.md`.

## Tests

| Where | What | Run |
|---|---|---|
| `tools/boundaries.test.ts` | ESLint API on lint fixtures: module->module error, theme->kit error, theme-test->kit ok, svelte type-sig no unused-var | `pnpm vitest run --project tools` |
| `tools/gen-registry.test.ts` | ID_RE equality, empty registries, `_` skipped, duplicate/folder-mismatch errors, scaffold rejects/refuses overwrite, placeholders | same |
| `tools/new-module.test.ts` | Real scaffold + install + own tests for module and theme; invalid id exit 1 | same (slow, needs pnpm store) |
| `tools/theme-rules.test.ts` | Per theme: text colours reach 4.5:1 on surface (day/night) from `tokens.css` `--db-*`; theme `strings` only rename existing keys with same `{placeholders}`; no fixed text colour on `--db-accent` backgrounds | same |
| `e2e/*.spec.ts` | Playwright on prod build | `pnpm e2e` (needs `pnpm exec playwright install chromium`) |
| `deploy/test/*.bats` | Fake-root tests with stubbed externals (`stub`, `make_env` in `helpers.bash`); `install`, `install-update`, `units`, `caddy`, `launcher`, `backup` (largest, 619 lines) | `docker build -f deploy/test/Dockerfile -t dashboard-deploy-test . && docker run --rm dashboard-deploy-test` (debian stable-slim; runs as root) |

- Test files must live in `deploy/test` (`helpers.bash` refuses otherwise; `make_env` copies the deploy dir).
- Vitest everywhere is deterministic and offline; e2e is the only suite on a real clock.
- Single package: `pnpm --filter @dash/module-<id> test`; one root project: `pnpm vitest run --project <name>`.

## Extend here

- New root script: edit `package.json` (shared file: orchestrator only per CLAUDE.md); keep the `pre*` gen hook if it needs registries.
- New module/theme: `pnpm new:module <id>` / `pnpm new:theme <id>`, `pnpm install`, then edit the package. To change what scaffolds: edit `tools/templates/<kind>/**` (use `__ID__ __NAME__ __TABLE_PREFIX__`); `tools/new-module.test.ts` verifies the output passes its own tests.
- New registry output: edit `tools/gen-registry.ts` (add a `*File` builder, call in `generate`), update `tools/gen-registry.test.ts`; generated files go under `apps/<app>/src/generated/` (lint-ignored).
- New import rule: edit `elements` and the `rules` array in `eslint.config.js`; add a fixture in `tools/lint-fixtures/` plus an element entry mapping it to a fake module/theme, and a case in `tools/boundaries.test.ts`.
- New theme in e2e: add to `THEMES` in `e2e/themes.spec.ts` (scenes + title); every `TILES` module needs `fixtures/tile.json`.
- New e2e spec: `e2e/<name>.spec.ts`, import `test`, `expect`, `expectNoProblems`, `signIn` from `./fixtures`.
- New CI step (e2e, bats, budget): edit `.github/workflows/ci.yml`; e2e needs `playwright install chromium` and a prior `pnpm build`.
- Installer step: add `deploy/lib/<concern>.sh` (source only, `# shellcheck shell=bash`), call from `deploy/install.sh` in order, add a case to `deploy/test/install*.bats` using `stub`; update `deploy/README.md`.
- New systemd unit: add to `deploy/systemd/`, install in `lib/services.sh`, assert in `deploy/test/units.bats`.
- Caddy change: edit `deploy/caddy/Caddyfile.tmpl` (only the three `${}` vars are substituted), assert in `deploy/test/caddy.bats`.
- Launcher field: server schema in `apps/server/src/core/launcher/`, `config/launcher.example.yaml`, `deploy/launcher/gen-units.sh` + templates, `deploy/test/launcher.bats`, `docs/ops/launcher.md`.
- Backup change: `deploy/backup/{backup,restore,env}.sh`, `deploy/test/backup.bats`, `docs/ops/backup-restore.md`.

## Ops docs (`docs/ops/`)

| File | Covers |
|---|---|
| `setup-guide.md` | Futro to running dashboard: Debian, SSH keys, Tailscale+ACL, installer, first sign-in, phone app |
| `update-and-rollback.md` | 3-command update, pre-update backups, rollback after failed or bad update |
| `backup-restore.md` | Nightly backup, age + NAS target (rsync/path), restore, restore drill |
| `launcher.md` | launcher.yaml apps, same-origin security warning, requirements, troubleshooting |
| `second-person.md` | Tailscale access, user creation, module grants, 2FA, app passwords |
| `calendar-sync.md` | CalDAV clients (Apple, DAVx5, Thunderbird), URL layout, troubleshooting |
| `troubleshooting.md` | doctor checks, disk space, DB-only restore, lost secret.key, lockout |
