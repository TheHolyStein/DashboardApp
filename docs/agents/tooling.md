# Tooling, build, CI

Root scripts, fast loops, registry generation, scaffolding, lint rules, Vitest/Playwright config, CI. Deploy kit: `deploy.md`.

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
| `tools/*.test.ts` | `boundaries`, `docs`, `gen-contract-docs`, `gen-registry`, `i18n-completeness`, `new-module`, `seed-demo`, `theme-rules` (see Tests) |
| `e2e/global-setup.ts` | Builds if dist missing, creates users, boots prod server on free port |
| `e2e/fixtures.ts` | `test` with `problems`, `ADMIN`, `MEMBER`, `signIn`, `signOut`, `addClock`, `clockTile`, `expectNoProblems` |
| `e2e/smoke.spec.ts` | Auth, theme/mode, catalog, pages, member perms, CSP/headers, SW, PWA manifest, background, grid drag/resize, detail dialog focus trap |
| `e2e/clock.spec.ts` | Clock tile add/seconds/pane/timer |
| `e2e/themes.spec.ts` | Per theme in `THEMES` (all but default): fixture tiles day/night desktop+phone |
| `e2e/{a11y,permissions,kitchen,pantry,new-modules}.spec.ts` | Accessibility, member permissions, kitchen flow, pantry, productivity modules |
| `e2e/tsconfig.json` | e2e typecheck config |
| `.github/workflows/ci.yml` | Single job `check` on push + pull_request |
| `tools/svelte-check.ts` | svelte-check over module + theme `.svelte` files using `apps/web`'s binary and `tools/tsconfig.svelte.json` (+ `tools/svelte-assets.d.ts`); `node tools/svelte-check.ts [dir]` |
| `tools/check-module.ts` | `pnpm check:module <id>`: gen once, then tsc + svelte-check + eslint on `modules/<id>` + its vitest |
| `tools/docs.test.ts` | Docs staleness: contract-changes number == CONTRACT_VERSION, one `docs/agents/modules/<id>.md` per module, backticked repo paths and `.md` links in `docs/agents` exist |

## Interfaces

### Root scripts (`package.json`)

| Script | Does |
|---|---|
| `dev` | `node tools/dev.ts` (predev: `pnpm gen`) |
| `gen` | `node tools/gen-registry.ts` |
| `lint` / `typecheck` / `test` | `pnpm gen` then the matching `*:run` script |
| `lint:run` | `eslint . --ignore-pattern tools/lint-fixtures` (no gen) |
| `typecheck:run` | `pnpm -r --if-present typecheck && tsc --noEmit -p tsconfig.json && pnpm typecheck:svelte` (no gen) |
| `typecheck:svelte` | svelte-check over modules + themes (`tools/svelte-check.ts`); per module: `pnpm --filter @dash/module-<id> typecheck:svelte` |
| `test:run` | `vitest run` (no gen) |
| `check` | `pnpm gen && lint:run && typecheck:run && test:run` (gen runs once). No bundle budget, no prettier, no e2e |
| `check:module <id>` | fast loop for one module (see above) |
| `build` | `pnpm -r --if-present build` (prebuild: gen) |
| `e2e` | `playwright test` (needs a prior `pnpm build`; see Playwright) |
| `new:module <id>` / `new:theme <id>` | scaffold (both already run `gen`) |
| `theme:stills <theme> [scene...]` | `node tools/theme-stills.ts` |
| `seed:demo` | demo data via `tools/seed-demo.ts` |
| `dev:admin` | CLI `user:create --role admin` via `apps/server/src/auth/cli.ts` with `register-ts.ts` |
| `gen:contract-docs` | regenerates `docs/dev/contract.md` from `packages/contract/src` |

Only `dev` and `build` keep `pre` hooks; `lint`, `typecheck`, `test` call `pnpm gen` explicitly, so `check` generates once. Use the `*:run` forms when registries are fresh.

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
- Run one spec: `pnpm e2e e2e/clock.spec.ts`; one test: `pnpm e2e --grep "<title>"`. First time: `pnpm exec playwright install chromium`. After code changes run `pnpm build` yourself (stale dist is reused).
- Setup: temp dir with `data/`, `config/`, random 32-byte `secret.key`; env `NODE_ENV=production`, `DASH_DATA_DIR`, `DASH_CONFIG_DIR`, `DASH_SECRET_KEY_FILE`, `DASH_PORT=<free>`; creates users via `node apps/server/dist/cli.js user:create --name --role` with `DASH_PASSWORD`; waits for `/api/health` (30 s); sets `E2E_BASE_URL`. Teardown SIGTERM, deletes temp.
- Users: `ADMIN e2e-admin`, `MEMBER e2e-member`.
- `expectNoProblems` fails on console errors (except the 401 from `/api/me` before sign-in), page errors, CSP violations.
- `DASH_THEME_SHOTS=1` writes screenshots to `docs/themes/<id>/`. One theme: `pnpm e2e --grep theme:<id>`. Themes list is hard-coded in `e2e/themes.spec.ts` `THEMES` (scenes + title); tiles in `TILES` use `modules/<id>/fixtures/tile.json`.
- Tests use `Date.now()` of the real clock (e2e only).

### CI (`.github/workflows/ci.yml`)
checkout@v7 -> pnpm/action-setup@v6 -> setup-node@v7 (node 24, `cache: pnpm`) -> `pnpm install --frozen-lockfile` -> `pnpm check` -> `pnpm build`. No e2e, no bats, no bundle-budget step in CI.

## Invariants / gotchas

- Bundle budget: the gzip limits in `CLAUDE.md` (shell < 150 KB, module chunk < 60 KB) are not enforced by `pnpm check` or CI. Measure them with `tools/perf/bundle.mjs` after `pnpm build` before saying they hold.
- CI vs local: gitignored `src/generated/*` and a warm pnpm cache hide failures; `CI=true` makes pnpm default to frozen lockfile. Before pushing, reproduce in a fresh clone: `CI=true`, empty `npm_config_store_dir` and `npm_config_cache_dir`, then `pnpm install --frozen-lockfile && pnpm check && pnpm build`. Then `gh run watch`.
- `tools/new-module.test.ts` scaffolds `zz-scaffold-test` / `zz-scaffold-theme`, runs `pnpm install --prefer-offline --no-frozen-lockfile` (needed because linking changes the lockfile and CI=true would freeze), runs their tests, and in `afterAll` restores `pnpm-lock.yaml`, reinstalls offline frozen, regenerates registries. Timeout 240 s. Interrupted run can leave stray `modules/zz-*` / `themes/zz-*` dirs and a modified lockfile: remove and `git checkout pnpm-lock.yaml`.
- `tools` vitest project runs files serially (`fileParallelism:false`) because they touch the shared tree.
- Import boundaries live in the eslint config; `tools/templates/**` is lint-ignored, `tools/lint-fixtures/**` is excluded from `pnpm lint` and linted only by `tools/boundaries.test.ts`.
- `pnpm-workspace.yaml` `allowBuilds`: `esbuild` and `msw` false (no postinstall); `install.sh` rebuilds only `better-sqlite3 @node-rs/argon2 sharp`. A new native dependency needs adding there and in `deploy/lib/build.sh`/`packages.sh` flow. Patched dep `ical.js@2.2.1`: bumping the version requires renaming key and patch file and regenerating the patch.
- Generated registries are not committed; `pnpm new:module|new:theme` already run `gen`, then `pnpm install` links the package. After deleting a module/theme run `pnpm gen`. `pnpm lint|typecheck|test|check` and `dev|build` generate for you; `*:run` scripts do not.
- The `tools` vitest project is serial (`fileParallelism:false`) and slow (`new-module.test.ts` installs and runs a scaffold, ~25 s+). Run single files: `pnpm vitest run --project tools tools/<file>.test.ts`; never the whole project in a fast loop.
- `pnpm new:module` already runs `gen`; only `pnpm install` is needed afterwards (to link the package).
- Lint rule `no-restricted-syntax` in `modules/**` (not tests/server) flags a `?` inside the first argument of `api.get|delete|post|patch|put`: `moduleApi` rejects it client-side. Fix: `api.get(path, {query})`. Its fixture-free test is in `tools/boundaries.test.ts`.

## Tests

| Where | What | Run |
|---|---|---|
| `tools/boundaries.test.ts` | ESLint API on lint fixtures: module->module error, theme->kit error, theme-test->kit ok, svelte type-sig no unused-var | `pnpm vitest run --project tools` |
| `tools/gen-registry.test.ts` | ID_RE equality, empty registries, `_` skipped, duplicate/folder-mismatch errors, scaffold rejects/refuses overwrite, placeholders | same |
| `tools/new-module.test.ts` | Real scaffold + install + own tests for module and theme; invalid id exit 1 | same (slow, needs pnpm store) |
| `tools/theme-rules.test.ts` | Per theme: text colours reach 4.5:1 on surface (day/night) from `tokens.css` `--db-*`; theme `strings` only rename existing keys with same `{placeholders}`; no fixed text colour on `--db-accent` backgrounds | same |
| `e2e/*.spec.ts` | Playwright on prod build | `pnpm e2e` (needs `pnpm exec playwright install chromium`) |
| `tools/docs.test.ts` | docs staleness (see Files) | same |
| `tools/i18n-completeness.test.ts` | every `t()` key has a German entry with the same placeholders, no unused entries, run-time keys listed in `tools/i18n-dynamic.ts` | same |

- Vitest everywhere is deterministic and offline; e2e is the only suite on a real clock.
- Single package: `pnpm --filter @dash/module-<id> test`; one root project: `pnpm vitest run --project <name>`.
- Single root vitest project: `pnpm vitest run --project <package name, e.g. @dash/module-basket>`; single file: `pnpm vitest run <path>`.

## Extend here

- New root script: edit `package.json` (shared file: orchestrator only per CLAUDE.md); keep the `pre*` gen hook if it needs registries.
- New module/theme: `pnpm new:module <id>` / `pnpm new:theme <id>`, `pnpm install`, then edit the package. To change what scaffolds: edit `tools/templates/<kind>/**` (use `__ID__ __NAME__ __TABLE_PREFIX__`); `tools/new-module.test.ts` verifies the output passes its own tests.
- New registry output: edit `tools/gen-registry.ts` (add a `*File` builder, call in `generate`), update `tools/gen-registry.test.ts`; generated files go under `apps/<app>/src/generated/` (lint-ignored).
- New import rule: edit `elements` and the `rules` array in `eslint.config.js`; add a fixture in `tools/lint-fixtures/` plus an element entry mapping it to a fake module/theme, and a case in `tools/boundaries.test.ts`.
- New theme in e2e: add to `THEMES` in `e2e/themes.spec.ts` (scenes + title); every `TILES` module needs `fixtures/tile.json`.
- New e2e spec: `e2e/<name>.spec.ts`, import `test`, `expect`, `expectNoProblems`, `signIn` from `./fixtures`.
- New CI step (e2e, bats, budget): edit `.github/workflows/ci.yml`; e2e needs `playwright install chromium` and a prior `pnpm build`.
