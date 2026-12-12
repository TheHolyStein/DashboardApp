# Contract change 005: v5, offline state, queries, pages

`CONTRACT_VERSION` 4 to 5 (commit 3036603). Additive only. Written retroactively from git history. Later additive changes (b237703, 55afc25) landed without a further bump; they are listed below and are part of v5.

## v5 proper (3036603)
- `SnapshotDto.offlineSince?: string`: while the internet is down, since when. Set together with `stale` on modules that need the internet. `Tile` (`@dash/ui`) takes `offlineSince` and shows "Offline since ..." instead of the stale badge.
- Event `wled.apply.request` gains `restore?: boolean`: puts back the state from before the last colour apply of the `air-wled` link; nothing remembered = nothing happens.

## Added after the bump, same version (b237703)
- Cross-module queries: `packages/contract/src/queries.ts` (`queries` catalog: `dated.items`, `shopping.needs`; `DatedItem`, `ShoppingNeed`, `QueryName/Args/Result/Ctx/Answer`). `HostServices.query(name, args, {as})`; `ModuleServer.answer`; manifest `provides?` / `queries?` (unknown names fail `validateManifest`). Event `query.changed {name, source}`.
- Full pages: manifest `page?: {order, title, icon}`, `ModuleClient.page`, `PageProps` (detail-like props plus `params`, `navigate`, `users`, `me`, `call`).
- Manifest `defaultLevel?: 'view'|'edit'` (grant for members without a stored row; must be in `levels`).
- Events `basket.add.request`, `basket.remove.request`; `TodoList` gains `'day'`.
- (55afc25) `validateManifest` rejects non-positive tile sizes and `timeoutSec`.

## Migration
None required for existing modules and themes.
