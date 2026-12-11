# links (Quick links module)

Icon grid of user-defined links (in-app paths and websites). Stateless on the server: all data lives in instance settings.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile sizes, `settings` zod schema, `link` schema, URL and icon rules, `MAX_LINKS` |
| `server/index.ts` | `defineServer({ manifest })` only; no jobs, routes, migrations |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail, Settings })` |
| `client/Tile.svelte` | tile view; empty-state text; passes links to `LinkGrid`; icons-only at 1x1 |
| `client/Detail.svelte` | detail pane; search box over label and url; grid with `large` |
| `client/LinkGrid.svelte` | shared link list renderer; skips links failing `isAllowedUrl`; sets rel/target |
| `client/Settings.svelte` | custom row editor (label, address, icon, newTab, Up/Down/Remove, Add) |
| `fixtures/tile.json` | `{}`; tile fixture for the client contract suite |
| `env.d.ts` | ambient `*.svelte` module declaration |
| `package.json` | `@dash/module-links`; deps contract, module-kit, ui, zod; dev svelte, testing-library, vitest |
| `tsconfig.json` | extends `tsconfig.base.json`; noEmit; types node; lib ES2023 + DOM |
| `vitest.config.ts` | `moduleVitestConfig()` from `@dash/module-kit/vitest` |
| `README.md` | module readme (user-facing settings summary) |
| `tests/` | `client.test.ts` (contract suite + rendering, search, settings editor); `server.test.ts` (contract suite + schema rules) |

## Interfaces

**Manifest** (`manifest.ts`, default export `defineManifest`):
- id `links`, name "Quick links", version `0.1.0`, icon `link`, scope `user`, `multiInstance: true`
- tile: default `{w:3,h:2}`, min `{w:1,h:1}`, max `{w:12,h:4}`
- levels `['view','edit']`; jobs, publishes, subscribes, outbound all empty

**Named exports** from `manifest.ts`:
- `MAX_LINKS = 40`
- `isIconKey(icon: string): icon is IconKey` (membership in `ICON_KEYS` from `@dash/contract`)
- `isIconValue(icon: string): boolean` (`''`, theme icon key, or one emoji)
- `isAllowedUrl(url: string): boolean`
- `link` (zod object), type `Link`
- `settings` (zod object), type `Settings`

**Settings schema** (per instance):
- `links`: array of `link`, max 40, default `[]`
- `layout`: `'grid' | 'list'`, default `'grid'`
- `link` fields: `label` (trim, 1-80), `url` (trim, max 2048, `isAllowedUrl`), `icon` (trim, max 16, `isIconValue`, default `''`), `newTab` (bool, default false)

**URL rule** (`isAllowedUrl`): length 1..2048. Starting with `/`: must match `^\/(?![/\\])[^\s\p{Cc}\\]*$` (single slash, no whitespace/control/backslash). Otherwise no whitespace, control chars or backslash, and `new URL(url)` protocol must be `http:` or `https:`.

**Icon rule** (`isIconValue`): `''`, a `ICON_KEYS` entry, or one emoji matching `EMOJI_RE` (regional-indicator pair, or Extended_Pictographic with optional modifier/VS16 and ZWJ parts).

**Client components** (default export `defineClient`):
- `Tile`: props `TileProps<unknown, Settings>` (uses `settings`, `size`, `level`, `isOwner`, `t`)
- `Detail`: props `DetailProps<unknown, Settings>` (uses `settings`, `t`)
- `Settings`: props `SettingsProps<Settings>` (`value`, `onChange`, `t`); emits full `{ links, layout }`

**Client i18n keys** (fallback in parens):
- `m.links.setup`, `m.links.none`, `m.links.search`, `m.links.noMatch`
- `m.links.layout`, `m.links.grid`, `m.links.list`, `m.links.empty`
- `m.links.labelField`, `m.links.urlField`, `m.links.iconField`, `m.links.newTab`
- `m.links.badUrl`, `m.links.badIcon`
- `m.links.moveUp`, `m.links.moveDown`, `m.links.remove`, `m.links.add`

**Not present**: HTTP routes, bus events, DB tables or migrations, store keys, secrets, jobs, snapshots.

## Flow

1. Settings edit: `Settings.svelte` `update`/`move`/`remove`/`add` build a new `links` array and call `onChange({ links, layout })`. The shell stores it; the server validates against `settings` schema.
2. Tile render: `Tile.svelte` reads `settings.links` (default `[]`) and `settings.layout`. Empty list shows setup hint only when `level === 'edit' && isOwner`.
3. `iconsOnly = size.w === 1 && size.h === 1`; labels then hidden and `aria-label` set to label.
4. `LinkGrid.svelte` iterates links (key = index), skips any with `!isAllowedUrl(link.url)`, sets `href`, `rel="noopener noreferrer"`, `target="_blank"` only when external (`!url.startsWith('/')`) and `newTab`.
5. Icon: empty -> `Icon name="link"`; theme key -> `Icon name=...`; otherwise emoji in `<span aria-hidden>`.
6. Detail: `query` trimmed and lower-cased; filters on `label` or `url` substring; shows `m.links.noMatch` when empty result.

## Invariants / gotchas

- Stateless: no server state, no `host.*` use, no outbound requests. Adding server logic means adding `jobs`/`routes`/`outbound` to the manifest and the server module.
- Rendering re-checks `isAllowedUrl` (defence in depth): a bad URL in stored settings is silently not rendered, not an error.
- Keep `isAllowedUrl` in `manifest.ts` as the single rule; the settings editor and `LinkGrid` both import it. Do not inline a second copy.
- Protocol-relative (`//host`) and backslash paths are rejected on purpose (browsers read them as other hosts). `javascript:`, `data:`, `vbscript:` rejected by protocol check.
- Scheme-less addresses (`example.org`) are rejected; the editor shows `role="alert"` and `aria-invalid="true"`.
- `newTab` is ignored for in-app paths: they always open in the same tab.
- `LinkGrid` `{#each ... (i)}` keys by index; duplicate links must render (tested).
- `Settings.svelte` `add()` is a no-op at `MAX_LINKS`; the Add button is also disabled.
- `Settings.svelte` layout select emits `'list'` only for that exact value; anything else becomes `'grid'`.
- Detail search `maxlength="80"`; label/url matching is case-insensitive substring only.
- Icons: never pass raw settings strings into `Icon name` unless `isIconKey` is true; emoji is rendered as text only.
- No time handling, no secrets, no logs.
- Visual: uses `var(--db-*)` theme tokens (`--db-fg`, `--db-radius`, `--db-border`, `--db-focus`, `--db-crit`); respects `prefers-reduced-motion` in `LinkGrid`.

## Tests

- `tests/server.test.ts`: `runServerContractSuite(server, { moduleDir })` from `@dash/module-kit/testing`; then schema tests on `settings` and `isAllowedUrl` (javascript/data/vbscript rejection, protocol-relative/backslash/scheme-less rejection, accepted http(s) and in-app paths, icon keys and emoji, 40-link cap, defaults).
- `tests/client.test.ts`: `runClientContractSuite(client, { moduleDir, tileFixture: 'tile' })` from `@dash/module-kit/client`; then `@testing-library/svelte` render tests: rel/target, duplicate keys, invalid URL not rendered, 1x1 icons-only, empty-state by level, detail search, settings move/add/remove via `onChange`, add disabled at cap, invalid address alert.
- Helpers: `identityT` from `@dash/ui`; local `tileProps`, `detailProps`, `settingsProps` factories in the test file (full contract prop shapes, `api` cast).
- Run: `pnpm --filter @dash/module-links test` (vitest run). Typecheck: `pnpm --filter @dash/module-links typecheck`.

## Extend here

- New link field: add to `link` in `manifest.ts` (zod, with default if optional); update row editor in `client/Settings.svelte` (new `<label>` + `update(i, {...})`); render in `client/LinkGrid.svelte`; add a schema test in `tests/server.test.ts` and an editor test in `tests/client.test.ts`.
- New URL rule: change `isAllowedUrl` in `manifest.ts` only; it is reused by schema, `LinkGrid` and `Settings.svelte`; extend the accept/reject lists in `tests/server.test.ts`.
- New icon source: extend `isIconValue` in `manifest.ts`; render branch in `LinkGrid.svelte`; test in `tests/server.test.ts` icon block.
- New layout: add to `settings.layout` enum; add option in `Settings.svelte` select (and its `emit` ternary); add `.links.<name>` style in `LinkGrid.svelte`; test in `tests/client.test.ts`.
- Server-side data (e.g. link health checks): add `jobs`/`outbound` to manifest, implement in `server/index.ts` through `host.http`, add tests with `fixtures/`. Do not add a `host.*` call from client code.
- New UI text: wrap in `t('m.links.<key>', 'fallback')`.
