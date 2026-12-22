# Basket (`modules/basket`)

Household shopping basket: ingredients needed for a chosen range (from `shopping.needs` providers, i.e. planned recipes) merged with manually added items, one shared trip state, full page + small tile. Module id `basket`, scope `shared`, `multiInstance: false`, `defaultLevel: edit`, levels `view|edit`, `page: { order: 30 }`. No network, no jobs. Package `@dash/module-basket`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | `queries: ['shopping.needs', 'pantry.stock']`, `subscribes: query.changed, basket.add.request, basket.remove.request`, page entry |
| `server/index.ts` | `createServer()`: setup (snapshot pusher), bus handlers, routes, `viewFor`, `pushSnapshot` |
| `server/items.ts` | Manual items CRUD, request upsert/remove, `state` (ticks), `off` groups, trip rows, `pruneStale`, `newTrip` |
| `server/needs.ts` | Trip range resolution (`TripRange`), `Need` type, `host.query('shopping.needs')` wrapper |
| `server/snapshot.ts` | `buildView` -> `BasketView` (`trip`, `groups`, `rows`, `failed`, `pantryFailed`); merge via `mergeNeeds` from `@dash/module-kit/food`, then pantry subtraction |
| `server/stock.ts` | `subtractStock`: takes the pantry's share off a merged row (units g/kg, ml/l convertible) |
| `server/migrations.ts` | Migration 1: `m_basket_items`, `m_basket_state`, `m_basket_off`, `m_basket_trip`; migration 2: `m_basket_anyway` |
| `client/Page.svelte` | Page: `RangePicker`, By aisle / By recipe toggle, New trip (confirm), `RecipeStrip`, `Rows`, `AddItem` |
| `client/store.svelte.ts` | `BasketStore`: `GET /view` (query `tz`) on mount and on every snapshot change, optimistic mutations, newest answer wins (sequence counter) |
| `client/{RecipeStrip,Rows,AddItem,Tile,Detail}.svelte` | Strip chips with on/off checkbox, `ChecklistRow` rows + collapsed "In the basket", add field, tile, detail |
| `fixtures/tile.json`, `fixtures/detail.json` | `BasketView`-shaped fixtures |
| `tests/` | `helpers.ts` (mock `pantry.stock` provider), `items`, `needs`, `pantry`, `requests`, `server` (contract suite), `client` |

## Interfaces

**Routes** (module mount `/api/m/basket`):

| Method path | Level | Notes |
|---|---|---|
| GET `/view` | view | query `tz`; answers `BasketView` for the caller. Never prunes |
| POST `/items` | edit | manual item `{name, qty?, unit?, note?}` (category guessed server-side); answers `{id}`; unknown unit text becomes null unit |
| PATCH `/items/:id` | edit | edit manual item |
| DELETE `/items/:id` | edit | remove manual item (204) |
| POST `/needs/toggle` | edit | `{key, done, tz?}`; the route the client uses (keys do not fit in a client path). `POST /needs/:key/toggle` `{done, tz?}` does the same; key is a merged row key or a single need key; unknown key 404; ticks every part (manual parts too) |
| POST `/groups/:id/toggle` | edit | `{on}`: switch a planned meal on/off for this trip |
| PUT `/trip` | edit | `{preset, from?, to?}`; custom trip capped at 62 days (`invalid`, HTTP 422); clears ticks and switch-offs |
| POST `/trip/new` | edit | "New trip": clears ticks, switch-offs and "Buy anyway", keeps open manual items |
| POST `/anyway` | edit | `{key, on}`: keep a pantry-covered merged row on this trip's list (body only, keys contain `|`) |
| POST `/pantry/clear` | edit | `{keys, tz?}`: clears the ticks of those rows and removes their manual items; answers `{count}`. The client calls it only after pantry's own `POST /items/bulk` (via `PageProps.call`) succeeded, so the pantry grant is enforced by the pantry |

Handlers return 204 (undefined) unless noted. Errors: `invalid` (422), `not_found` (404).

**Bus**: subscribes `query.changed` (`shopping.needs` or `pantry.stock` -> push snapshot), `basket.add.request {sourceKey, name, qty, unit, note, createdBy}` (idempotent upsert by `sourceKey`; done/deleted request items are tombstoned and never revived), `basket.remove.request {sourceKey}`. Publishes nothing. Producers: calendar `#shopping`, todo shopping hand-over.

**Snapshot** (module-wide, `host.push(null, {rev, openManual})`, type `BasketSnapshot`): only a change marker, pushed after every mutation, request and `query.changed`. It reaches users without a recipes grant, so never put provider data in it; clients read `BasketView` from their own `GET /view` and refetch when the marker changes.
`BasketView = { trip: {preset, fromDate, toDate}, groups: BasketGroup[], rows: BasketRow[], failed: string[], pantryFailed: boolean }`; `BasketGroup = {id, title, date, on, createdBy, needs}`; `BasketRow = {key, name, qty, qtyMax, unit, category, done, doneBy, sources[{groupId,title}], createdBy[], manualId, have, atHome, anyway}`.

**Pantry**: `viewFor` also asks `pantry.stock` (as the caller). Per merged row: stock of the same normalized name in a compatible unit is subtracted (qty shrinks, `have` says how much is at home); fully covered -> `atHome` (collapsed "At home (n)" section with a "Buy anyway" toggle, per trip in `m_basket_anyway`; `anyway` rows show the full need again with "Already at home" to undo); a pantry entry without quantity, or an unquantified need with any stock, counts as covered; an incompatible unit or zero stock changes nothing. A failing pantry sets `pantryFailed` (no subtraction, small note); a user without a pantry grant just gets an empty answer. `query.changed` for `pantry.stock` refreshes the snapshot.

**DB** (migration 1): `m_basket_items` (id, name, qty, unit, category, note, source_key, created_by, created_at, done, done_at, done_by, deleted), `m_basket_state` (key PK, done, done_by, done_at), `m_basket_off` (group_id PK), `m_basket_trip` (single row `id = 1`: preset, from_date, to_date, started_at).

**i18n**: `module.basket.*` (title, byAisle, byRecipe, newTrip, newTripAsk, newTripYes, cancel, add, addLabel, addPlaceholder, addFailed, include, ingredients, inBasket, empty, partial, loadFailed, invalid, failed, remove, manual, aisle.<category>).

## Flow

1. Page mounts / snapshot changes -> `store.refresh()` -> `GET /view` with query `tz` = user zone.
2. `viewFor`: resolve the trip range in the zone -> `host.query('shopping.needs', range, {as: user})` -> `buildView` merges needs + manual items (`mergeNeeds`: normalised name, compatible unit, g/kg and ml/l only; incompatible units side by side) -> rows carry source recipes and creator ids.
3. Tick: `POST /needs/toggle` (optimistic in the store, then refetch; failed POST keeps the typed text and shows an error).
4. Recipe strip: `POST /groups/:id/toggle`; "off" groups leave the totals.
5. Any mutation, `query.changed`, or add/remove request -> `pushSnapshot` (fire-and-forget in routes) so a second shopper sees ticks live.

## Invariants / gotchas

- The household snapshot is computed as the first admin (admins always have edit), in the first admin's time zone. It is the only place stale ticks and switched-off groups are pruned (`pruneStale`), and only when no provider failed. `GET /view` never prunes: a member without a grant, or in another zone at a week boundary, sees a different answer and would drop ticks still valid for others.
- Needs keys are `<planId>:<ingredientId>` (from recipes); merged rows are keyed by a stable merged key; a tick on a merged row ticks all parts.
- Trip state is household-wide: range change and "New trip" clear `state` and `groups_off`.
- Provider results appear only for users with a grant on the provider (core query rule), so a user without a recipes grant sees only manual items; `failed` lists non-answering providers (UI shows a notice).
- Request tombstones: items made by `basket.add.request` stay as tombstones after delete/done so a repeated request cannot resurrect them.
- Strip chips carry no servings (not in `BasketView`). Manual rows get a remove button; request-made rows do not.
- Use `host.now()`, never `Date.now()` (client `Page` aside).

## Tests

- Run: `pnpm --filter @dash/module-basket test`; typecheck `pnpm --filter @dash/module-basket typecheck`.
- `tests/helpers.ts` shared setup; `items.test.ts` CRUD/requests/trip; `needs.test.ts` merge and range; `requests.test.ts` bus handlers; `server.test.ts` contract suite; `client.test.ts` Page/Rows/AddItem (races, focus, 44 px tick wrapper).
- E2E: `e2e/kitchen.spec.ts` (recipe -> plan -> calendar -> basket, desktop + 400 px phone), `e2e/pantry.spec.ts` (pantry item -> basket "At home").

## Extend here

- New aisle: `FoodCategory` and keyword table in `packages/module-kit/src/food/category.ts` (shared, orchestrator), then `aisle.<id>` i18n in `Rows.svelte`.
- Stock subtraction lives in `server/stock.ts` (called per merged row in `buildView`).
- New route: `r.<method>(path, {level, body?, query?}, handler)`; call `pushSnapshot` after a write; test in `tests/items.test.ts`.
