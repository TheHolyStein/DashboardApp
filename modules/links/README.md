# Quick links (`links`)

An icon grid of your own links: pages on this dashboard (in-app paths such as `/network`) and websites.
The tile shows the links; the detail pane shows the same grid larger with a search box.

**No server state.** The links live in the instance settings. The module has no jobs, routes, migrations or outbound
requests, so nothing is fetched and nothing is stored on the server.

## Settings (per instance)

- `links`: up to 40 entries of `{ label, url, icon, newTab }`. Rows are reordered with Up and Down buttons.
  - `label`: 1 to 80 characters.
  - `url`: `https://` or `http://` address, or an in-app path starting with a single `/`. `javascript:`, `data:`,
    protocol-relative `//host` and backslash paths are rejected by the schema.
  - `icon`: a theme icon key, one emoji, or empty for the default link icon.
  - `newTab`: external links open in a new tab; in-app links always open in the same tab.
- `layout`: `grid` (default) or `list`.

At the 1×1 tile size only the icons show; each link keeps its label as its accessible name.

## Files

- `manifest.ts`: id, tile sizes, settings schema and the URL and icon rules (`isAllowedUrl`, `isIconValue`).
- `server/index.ts`: `defineServer({ manifest })` only.
- `client/`: `Tile.svelte`, `Detail.svelte`, the shared `LinkGrid.svelte`, and `Settings.svelte` (the custom row editor).
- `fixtures/tile.json`: empty object, only because the contract suite needs a tile fixture.
- `tests/`: contract suites from `@dash/module-kit`, plus schema, rendering and settings tests.

Run `pnpm --filter @dash/module-links test`.
