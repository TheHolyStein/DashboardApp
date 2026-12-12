# Recipes: task checklists

Each recipe: files to touch, then tests to run. `<id>` = module id. Fast loop for module work: `pnpm check:module <id>`; `pnpm check` once at the end. Contract/kit/root/other-module edits are not yours: see "Request a contract change".

## New module
1. `pnpm new:module <id>` (already runs `gen`), then `pnpm install` to link the package. Edit the commented stubs in `modules/<id>/manifest.ts`, `server/index.ts`, `client/*`.
2. Add `fixtures/tile.json` (+ `detail.json`, pass `detailFixture`), module doc `docs/agents/modules/<id>.md` and a row in `docs/agents/README.md` (`tools/docs.test.ts` requires the doc).
3. Test: `pnpm check:module <id>` (server + client contract suites must pass).

## Add a route (with permission level)
1. `modules/<id>/server/index.ts`: `r.<get|post|put|patch|delete>(path, {level: 'view'|'edit', body?: zod, query?: zod, instance?}, handler)`. `level` is mandatory: reads `view`, anything that changes shared state `edit`; a non-GET `view` route is only for the caller's own state and must be listed in `viewWrites` in `tests/server.test.ts`.
2. Call `pusher.push(...)` after a write that changes the snapshot. Handlers return JSON, `undefined` (204) or `BinaryResponse`.
3. Client: `api.get(path, {query})`, `api.delete(path, {query})`, `api.post(path, body)`. Never a `?` in the path (rejected client-side, lint flags it).
4. Tests: `tests/routes.test.ts` with `createMockRouter` (check 403 at `view`, 422 on bad body, 204 on delete); `pnpm check:module <id>`. Update the route table in `docs/agents/modules/<id>.md`.

## Add a setting
1. `manifest.ts`: add the field to `settings` (per instance) or `config` (admin, module-wide) with a zod default; no `secret` widget in `settings`. `.meta({hidden: true})` hides it from the generated form.
2. Server reads `manifest.settings.parse(req.instance.settings)` / `host.config()`; client `Settings` is only needed for custom widgets (the shell generates the form from the schema).
3. Visible labels go through `t('m.<id>.<key>', fallback)`. Tests: client contract suite + a route/job test with the new value.

## Add a secret
1. `manifest.ts`: `secrets: [{name, label}]` (or a config field with `.meta({widget: 'secret'})`, stored under its dotted path).
2. Server: `await host.secrets.get(name)` (undefined when unset: handle it). Never put it in a snapshot, setting, log or response; the suite checks snapshots for the sentinel `S3CR3T-`.
3. Admin sets it in the module's admin screen (write-only). Test with `createMockHost` secrets; `pnpm check:module <id>`.

## Add a snapshot / push
1. `setup(host)`: `pusher = createSnapshotPusher(host)` (per host, never module scope). Build the data in one pure function.
2. `pusher.push(instanceId | null, data)` after job runs and writes (`null` = module-wide `m:<id>` snapshot, used by full pages). Identical data is dropped; no secrets, no private data of one user in a shared snapshot.
3. Client: read `data` from tile/detail/page props (`data | undefined` must render). Add the shape to `fixtures/tile.json`. Test: assert `host.pushed`; `pnpm check:module <id>`.

## Add a job
1. `manifest.ts` `jobs: [{name, intervalSec >= 5, mode: 'always'|'whenViewed', per: 'module'|'instance', timeoutSec?}]`; `server/index.ts` `jobs: {<name>: async ({host, instance, signal}) => ...}` (keys must match).
2. Outbound calls only via `host.http.fetch` with the host in manifest `outbound`; wrap in `abortable(signal, ...)`; use `host.now()`; a throw marks the snapshot stale (do not swallow upstream errors).
3. Tests: run it against `host.respond(...)` fixtures (no live network); the server suite checks "job survives bad upstream" and abort.

## Add a module page
1. `manifest.ts`: `page: {order, title, icon}`; `client/Page.svelte` (`PageProps`: data from the `m:<id>` snapshot, `params`, `navigate`, `users`, `call`); `client/index.ts`: `page: Page`. Strings `module.<id>.page`.
2. Push a module-wide snapshot (`push(null, ...)`); the page calls its own routes via `api`. Keep it usable at 400 px.
3. Docs: `docs/agents/modules/<id>.md`. Tests: client test rendering the page; e2e if flow-critical (`e2e/<name>.spec.ts`, see `tooling.md`).

## Add a migration
1. `server/index.ts` `migrations`: append `{id: <next>, up: 'SQL'}`; never edit a shipped one. Only tables/indexes prefixed `m_<id with - as _>_`.
2. Keep reads backward compatible with rows written by the previous version.
3. Tests: `createMockHostWithSetup` applies them; the server suite statically checks table names. `pnpm check:module <id>`.

## Add a query provider / consumer
1. Query names live in the catalog `packages/contract/src/queries.ts` (shared: new names need a contract change). Existing: `dated.items`, `shopping.needs`.
2. Provider: manifest `provides: [name]`, server `answer: {[name]: async (ctx, args, host) => items}`; apply visibility for `ctx.userId`; publish `query.changed {name, source}` when the data changes.
3. Consumer: manifest `queries: [name]`, `host.query(name, args, {as: userId})` -> `{items, failed}`; show a notice when `failed` is non-empty; subscribe to `query.changed` to refresh.
4. Tests: provider `queryPrivacy` suite case; consumer with `createMockHost` fake providers.

## Add an event
Shared contract: not yours. Existing events: add to manifest `publishes` / `subscribes`, handle in server `on: {<event>: async (payload, host) => ...}`, publish with `host.bus.publish`. A new event name needs a contract change (below); the entry goes in `packages/contract/src/events.ts` with a zod payload, a `docs/contract-changes/` note and a test in `packages/contract/test/events.test.ts`.

## Add a theme token or icon
1. Token: shared (`packages/contract/src/tokens.ts` `REQUIRED_TOKENS`): contract change; then define it day + night in every `themes/*/tokens.css` and `tools/templates/theme`. Icon: add the key to `ICON_KEYS` in `packages/contract/src/theme.ts` (contract change), then themes may supply it in `icons.ts`.
2. Theme-local only: edit `themes/<id>/tokens.css` / `icons.ts` (text colours need 4.5:1; `tools/theme-rules.test.ts`).
3. Tests: `pnpm --filter @dash/theme-<id> test`, `pnpm vitest run --project tools tools/theme-rules.test.ts`.

## Request a contract change
Module agents cannot edit `packages/contract/**`, `packages/module-kit/**`, root files or other modules. Stop, do not work around it, and put this in your final message:
```
CONTRACT CHANGE NEEDED
Why: <what the module cannot do without it>
File: packages/contract/src/<file>.ts
Diff: <exact additive code to add; mock-host.ts / kit change if HostServices grows>
Version: <bump CONTRACT_VERSION to N? yes/no> + docs/contract-changes/00N-<name>.md (problem / change / affected / migration)
Tests: <contract test to add>
```
The orchestrator applies it; `tools/docs.test.ts` fails if the version and the change log disagree.

## Add a destructive action
Use `ConfirmButton` from `@dash/ui` (`label`, `confirmLabel?`, `onconfirm`; two-step inline confirm, disarms after 4 s). Render it only at `level === 'edit'` (pass `data-edit` to it, or mark a wrapper), and the route is `level: 'edit'`. Use `api.delete(path, {query})`. Never `window.confirm`. Test: client test clicks once (nothing sent), twice (request sent).

## Empty and error states
`Empty` for "no data yet" (text via `t()`), `InlineError` (`message`, `onretry?`) for a failed load or action; show it where the data would be, not as an alert. `data` undefined renders the empty state (suite case). Stale is shown by `TileHost` automatically: do not add a stale chip. Dates: `formatDateTime(value, {timeZone, locale, style})` with the `timeZone` and `locale` props.
