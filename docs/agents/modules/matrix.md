# Matrix (`modules/matrix`)

Eisenhower matrix, board shared (household) or private (instance owner) per instance setting. Module id `matrix`, v0.1.0, scope `shared`, `multiInstance: true`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, `QUADRANTS`, zod `settings` (`visibility`), wire types `WireItem`, `ItemList`, `Snapshot`, `publishes: ['todo.create.request']` |
| `server/index.ts` | migration 1, `setup` (pusher, epoch, rev), `onInstanceChange`, routes, `pushAll`, `commit` |
| `server/board.ts` | `ItemRow`, `boardIdFor`/`canUseBoard`, `wireOf`, `snapshotOf` (pure) |
| `client/Tile.svelte` | 2x2 grid; shared: snapshot only; private: owner loads `GET /items`, reloads on rev change |
| `client/Detail.svelte` | full matrix, controls (`data-edit`, instance owner at edit level) |
| `client/model.ts` | `openIn`, `summarise`, `newer(held, incoming)` |
| `fixtures/tile.json` | shared `Snapshot` |
| `tests/{server,client,routes}.test.ts` | contract suites, component + model tests, route/privacy tests |

## Interfaces

Settings: `visibility` `private|shared` default `shared`.

Routes (all `instance: 'required'`; body validated in the handler after the instance check, so outsiders get 404 not 422):

| Route | Level | Notes |
|---|---|---|
| `GET /items` | view | `ItemList {epoch, rev, visibility, items[]}` oldest first; 404 for a private board not owned by caller |
| `POST /items` `{title<=120, note<=1000?, quadrant}` | edit | returns `ItemList` |
| `PATCH /items/:id` `{title?, note?, quadrant?, done?}` | edit | 404 unknown/other board; `doneAt` set on done |
| `DELETE /items/:id` | edit | returns `ItemList` (200) |
| `POST /items/:id/todo` `{list?: day|week|month|deadline|chores}` | edit | publishes `todo.create.request` `{sourceKey: matrix:<id>, ownerId: user (private) or null, visibility}`; marks done; 409 if already done |

Snapshot `{epoch, rev, visibility, hidden, quadrants: {do|schedule|delegate|drop: {count, top}}}`; counts open items only; private: `hidden: true`, zero counts, no titles.

DB: `m_matrix_items (id, board_id, quadrant, title, note, done, done_at, created_at)`; board id `shared` or `user:<ownerId>`.

## Flow
1. Write route: `boardFor` (404 if private and not owner) -> parse -> SQL -> `commit` (rev++, list, `pushAll`).
2. Tile/Detail reload when a pushed `rev` is newer than held (or epoch differs).

## Invariants / gotchas
- Private data never in snapshots (viewers of a shared page receive every instance snapshot).
- Limits: 200 open items per board (POST and reopen answer 422, details.reason `full`, UI shows `m.matrix.full`); only the newest 50 done items per board are kept, pruned in `commit`. Boards are never deleted when an instance is removed.
- Last write wins (no versions). rev/epoch are in memory; a restart gets a new epoch.
- Ordering is `created_at, id`: tests advance the clock between adds (uuid v7 ties within a ms).
- Non-owners (shared page) see the shared matrix read-only; edit UI needs `isOwner`.

## Tests
`pnpm --filter @dash/module-matrix test` / `pnpm check:module matrix`.

## Extend here
New field: migration id 2, `ItemRow`/`wireOf` in `server/board.ts`, body schemas in `server/index.ts`, UI in `Detail.svelte`. Other `todo` lists: extend `TodoBody`.
