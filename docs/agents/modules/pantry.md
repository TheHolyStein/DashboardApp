# Pantry (`modules/pantry`)

Household stock: what is at home (name, optional quantity + unit, aisle category, optional best-before date, who changed it and when). Shared like the basket. Module id `pantry`, scope `shared`, `multiInstance: false`, `defaultLevel: edit`, levels `view|edit`, `page: { order: 40 }`. No network. Package `@dash/module-pantry`. Design: `docs/superpowers/specs/2026-12-12-pantry-and-meal-extras-design.md`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | `provides: ['pantry.stock']`, `publishes: query.changed`, no subscriptions, job `today` (hourly) |
| `server/index.ts` | routes, `answer['pantry.stock']`, `today` job, snapshot push (publishes `query.changed`, subscribes to nothing) |
| `server/items.ts` | `addItem` (merge), `patchItem`, `adjustItem`, `deleteItem`, `convert` (g/kg, ml/l) |
| `server/snapshot.ts` | `PantrySnapshot` (`rev`, `count`, `expired`), `PantryView` for `GET /items` |
| `server/migrations.ts` | Migration 1: `m_pantry_items` |
| `client/` | `Page` (add, grouped list, +/-, inline `EditRow`, delete), `Rows`, `AddItem`, `Tile`, `Detail`, `store.svelte.ts` |
| `tests/` | `items` (routes, merge, query, bus), `client`, `server` (contract suite) |

## Interfaces

| Method path | Level | Notes |
|---|---|---|
| GET `/items` | view | `?tz=`; `{items, today}`; each item has `expired` (past best-before in that zone) |
| POST `/items` | edit | `{name, qty?, unit?, bestBefore?}` merges (below); answers `{id}` |
| PATCH `/items/:id` | edit | `{name?, qty?, unit?, category?, bestBefore?}`; 404 unknown |
| POST `/items/:id/adjust` | edit | `{delta}`; quantity floors at 0 |
| DELETE `/items/:id` | edit | 204 |

**Merge**: same normalized name (`normalizeName`) and compatible unit (same unit, or g/kg, ml/l) adds quantities (in the existing row's unit); an entry without quantity ("salt") takes the quantity of a quantified add; the earlier best-before wins; authorship (`updated_by/at`) moves to the adder. Incompatible units stay as separate rows.

**Query** `pantry.stock` (args `{}`): every row as `{name (normalized), qty|null, unit|null}`. The core drops the answer for users without a pantry grant, so such a basket user gets no subtraction.

**Bulk add**: `POST /items/bulk` (edit) `{items: [{name, qty?, unit?}]}` merges each item like a single add in one transaction, records the caller, answers `{count}`. **Bus**: publishes `query.changed {name: 'pantry.stock', source: 'pantry'}` after every write.

**Snapshot** (module-wide): `{rev, count, expired}` only; the page and tile-detail render from `GET /items` and refetch when `rev` moves. `expired` is counted on the UTC day (job `today` refreshes it hourly without bumping `rev`).

## Gotchas

- `+`/`-` step by unit: g/ml 100, kg/l 0.5, others 1. Client api paths never contain `?` (GET uses the `query` arg).
- Editing a name re-derives the stored key; it does not merge into another row.
- No automatic consumption from cooking, no barcodes, no prices (spec "Not now").

## Tests

`pnpm --filter @dash/module-pantry test`; typecheck `pnpm --filter @dash/module-pantry typecheck`. E2E: `e2e/pantry.spec.ts`.
