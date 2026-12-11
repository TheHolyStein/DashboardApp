# Todo (`modules/todo`)

Household tasks in five lists (day, week, month, deadline, chores) with one level of sub-items; repeating chores with rotation; provides `dated.items`; tile + detail; one SQLite table; no network. The old `shopping` list moved to the basket module (see Shopping hand-over).

## Files

| Path | Role |
|---|---|
| `manifest.ts` | `settings` zod schema, wire types (`WireItem`, `ItemList`, `Snapshot`, `SnapshotItem`), `LISTS`, `BUCKETS`, manifest |
| `server/index.ts` | `createServer()` → default export: setup, routes, jobs, bus handlers, rev/epoch, pushes, summaries |
| `server/items.ts` | Item model, row mapping, validation, visibility, create/update/complete/reopen/delete/clear/purge |
| `server/buckets.ts` | Zone helper `makeZone`, `bucketer`, `addInterval`, `endOfIsoWeek`, `endOfMonth`, `endOfLocalDay`, `localDate` |
| `server/dated.ts` | `dated.items` answer (due items as `kind: 'todo'`, `toggleUrl` `/api/m/todo/items/:id/toggle`) |
| `server/requests.ts` | Bus request handlers' DB logic: `applyCreateRequest`, `applyRemoveRequest`, `applyReadLater` |
| `server/snapshot.ts` | `buildSnapshot` (tile push), `buildSummary` (day summary), `sortItems` |
| `server/migrations.ts` | Migration 1: table `m_todo_items` + index; migration 2: `parent_id` + index |
| `client/Tile.svelte` | Tile: groups, counts, checkboxes, quick-add; owner loads `/items`, others use snapshot |
| `client/Detail.svelte` | Detail: tabs Day/Week/Month/Deadline/Chores, `ChecklistRow` rows with sub-items and progress, editor, reorder, clear done, inline "Tick parent too?" confirm |
| `client/ItemRow.svelte` | One row (checkbox or mark, icon, title, due, assignee, tools) |
| `client/ItemEditor.svelte` | New/edit form; emits values only, parent calls API |
| `client/IconPicker.svelte` | Icon keys + fixed emoji set + custom emoji |
| `client/model.ts` | `Row`, `newer`, `conflictItem`, `isGone`, `withItem`, `inOrder`, `rowOf`, `parseQuickAdd`, `EditorValues` |
| `client/format.ts` | `localDay`, `formatDue` (23:59 shows as date only) |
| `client/minute.svelte.ts` | `useMinute()`: reactive `now` ticking each minute, paused when hidden |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `fixtures/tile.json`, `fixtures/detail.json` | Snapshot-shaped fixtures for client tests |
| `tests/` | Server unit + route + contract tests, client component tests (see Tests) |
| `README.md` | User-facing description (partly stale, see gotchas) |
| `env.d.ts`, `tsconfig.json`, `vitest.config.ts`, `package.json` | Build/test config; `@dash/module-kit/vitest` `moduleVitestConfig()` |

## Interfaces

**Settings** (`settings`): `lists` TodoList[] (default day, week, month, deadline, chores), `show` `'mine'|'all'` (default `mine`), `hideDone` bool (default true). Shapes the tile snapshot only.

**Manifest**: id `todo`, scope `shared`, `multiInstance: true`, tile default 3x4 / min 2x2 / max 6x8, levels `view`,`edit`, `config` empty.
`provides`: `dated.items`. `publishes`: `todo.changed`, `todo.day.summary`, `query.changed`, `basket.add.request`, `basket.remove.request`. `subscribes`: `todo.create.request`, `todo.remove.request`, `item.readLater`. `outbound: []`.

**HTTP routes** (`server/index.ts`, all under module mount):

| Method path | Level | Body/query | Answer |
|---|---|---|---|
| GET `/users` | view | | `{id,name,handle}[]` |
| POST `/items/:id/toggle` | edit | | flips done/open from the current state (no version needed; used by calendar through `toggleUrl`); answers the item |
| GET `/items` | view | `?list`, `?show=mine\|all` | `ItemList` |
| POST `/items` | edit | `NewBody`: list (`day|week|month|deadline|chores`; `shopping` is `invalid`), title, parentId (sub-item, one level), icon, note, qty, due, assigneeId, assigneeHandle, visibility, url, repeatEvery, repeatUnit, rotation | `ItemList & {itemId}` |
| PATCH `/items/:id` | edit | `PatchBody`: version (req), list, title, + fields, assigneeHandle | `ItemList` |
| POST `/items/:id/done` | edit | `{version, done}` | `ItemList` |
| DELETE `/items/:id` | edit | version in body or `?version=` (required) | `ItemList` |
| POST `/items/clear-done` | edit | `{list}` | `ItemList` |
| PUT `/order` | edit | `{list, ids[] ≤500}` | `ItemList` |

`ItemList` = `{ epoch, rev, userId, items: WireItem[], order: Partial<Record<list,string[]>> }`.
Errors: `invalid` (422; also unknown @handle, unknown assignee, rotation stranger, title/url/icon/repeat violations), `not_found` (404 for missing and for private items the caller cannot see), `conflict` (409, `details.item` = current WireItem).

**WireItem** fields: id, list, title, icon, note, qty, due, ownerId, assigneeId, visibility, done, doneAt, doneBy, version, url, fromCalendar (sourceKey starts `calendar:`), repeatEvery, repeatUnit, rotation, rotationIdx, createdAt, updatedAt, bucket.

**Snapshot** (pushed per instance): `{ epoch, rev, timeZone, counts: Record<Bucket,n>, items: SnapshotItem[] ≤12, canEdit }`.
`SnapshotItem`: id, title, icon, list, due, assigneeName, done, version. Shared items only (see gotchas). `canEdit` always true from server; client also ANDs `level`/`isOwner`.
`Bucket` = overdue | today | week | month | later | none.

**DaySummary** (`todo.day.summary`): `{ userId, date (YYYY-MM-DD local), overdue: n, due: {id,title,list}[] ≤20 }`.

**Bus events**
- publishes `todo.changed` `{itemId, kind: created|updated|done|deleted}`, one per changed item.
- publishes `todo.day.summary` only when the user's summary changed (or a new local day with non-empty summary); an empty one only to clear.
- subscribes `todo.create.request` `{sourceKey, list, title, due, assigneeId, icon, url, ownerId?, visibility?}`.
- subscribes `todo.remove.request` `{sourceKey}`.
- subscribes `item.readLater` `{title, url, source, userId?}`; creates a private `deadline` item with `sourceKey` `readLater:<url>` for `userId`, or for every admin when absent.

**DB** table `m_todo_items` (migration id 1; columns: id, list, title, icon, note, qty, due, owner_id, assignee_id, visibility, done, done_at, done_by, version, source_key, url, repeat_every, repeat_unit, rotation (JSON), rotation_idx, deleted (tombstone), spawned_id, anchor_day, request_json, created_at, updated_at; `UNIQUE(owner_id, source_key)`; index `m_todo_items_list(deleted, list, done)`).

**Store keys** (`host.store`): `rev` (number); `order:<userId>:<list>` (string[]).

**Secrets**: none. **Settings schema fields**: see above. **Client exports**: `Tile` (TileProps<Snapshot,Settings>), `Detail` (DetailProps<Snapshot,Settings>; reads `params.list`), via `client/index.ts`.

**Jobs**: `rollover`, every 900 s, mode `always`, per `module`; `handover`, every 3600 s, mode `always`, per `module` (shopping hand-over).

**i18n keys** (all `m.todo.*`, via `t(key, fallback)`): `bucket.{overdue,today,week,month,later,none,done}`, `list.{day,week,month,deadline,chores}`, `icon.<key>`, `unit.{day,week,month}`, `add`, `addItem`, `addFailed`, `saveFailed`, `loadFailed`, `loading`, `empty`, `emptyList`, `quickAdd`, `quickAddLabel`, `lists`, `conflict`, `conflictEditor`, `addSub`, `subItems`, `subTitle`, `clearDone`, `moveUp`, `moveDown`, `edit`, `editShort`, `complete`, `reopen`, `fromCalendar`, `titleLabel`, `note`, `due`, `dueHelp`, `clearDue`, `assignee`, `nobody`, `shared`, `repeat`, `repeatOn`, `every`, `unit`, `rotation`, `qty`, `icon`, `noIcon`, `emoji`, `save`, `cancel`, `delete`.

## Day list, sub-items, dated items, shopping hand-over

- **Day list** (`day`): items implied due end of the local day (23:59) when created without a date; earlier open ones show as overdue. Daily routines reuse chores recurrence (`repeat_unit: day`).
- **Sub-items** (`parent_id`, one level): inherit list, visibility and owner from the parent; deleting the parent, changing its list or visibility cascades. A grandchild or a repeat field on a sub-item is `invalid` (422). Parent wire item carries `progress {done,total}`; the client offers "Tick parent too?" when the last sub-item is ticked. Snapshot, summaries and tile exclude sub-items.
- **`dated.items`** answer (`server/dated.ts`): open and done dated items visible to the requester; `createdBy = owner`, `toggleUrl` set. Every write publishes `query.changed {name:'dated.items', source:'todo'}`.
- **Shopping hand-over**: job `handover` (3600 s, always, per module). First run records `{ids, startedAt}` under store key `handover.shopping.v1`, soft-deletes `shopping` rows; for 30 days each run re-publishes `basket.add.request` (`sourceKey = todo:<id>`, idempotent) for the recorded ids. `todo.create.request` / `todo.remove.request` with `list: 'shopping'` are forwarded to the basket events (remove only when no todo item matched the key). Non-numeric quantities ("1 dozen") go into the basket note. Remove after one release.

## Flow

1. Create (`POST /items`): zone = caller's saved zone (`host.users()`, default UTC) → resolve `assigneeHandle`/`assigneeId` → check rotation members → `createItem` (INSERT) → `respond`.
2. `respond`: if changes: `bump()` rev, `listOf()` (same sync step), then `finish`: start `persistRev`, publish `todo.changed` per change, `pushAll`, `publishSummaries`, await persist. Returns the caller's `ItemList`.
3. Done toggle: `completeItem` in a transaction (`UPDATE ... WHERE version = ?`, spawn next chore occurrence, set `spawned_id`). Reopen: removes untouched spawned occurrence in same transaction.
4. Bus `todo.create.request`: `applyCreateRequest` (upsert by owner+sourceKey, field-by-field follow) → `finish(bump())`.
5. `pushAll`: read stamp `{epoch,rev}` before first await → `Promise.all(instances, users)` → `buildSnapshot` per instance (sync) → push if instance still live; `SnapshotPusher` drops identical snapshots.
6. Tile (owner): `GET /items` into `held` (`newer()` keeps higher rev; new epoch always wins); any snapshot push with a new `epoch:rev` triggers reload. Buckets recomputed client-side in snapshot zone.
7. Tile tick: optimistic mark in `pending`; cleared on pushed version change or settle. 409/404 → hint and reload.
8. Detail save: `serial()` queue of calls; each answer applied via `newer()`; 409 keeps editor open with current values; 404 closes via reload.
9. Rollover job: `purgeDone` (done older than 30 days, non-request items), bump rev if removed, `pushAll`, `publishSummaries`.

## Invariants / gotchas

- Rev rule: raise `rev` in the same synchronous step as the SQLite write; snapshot/answer stamps are read before the first `await`. `respond`/`finish` follow this; keep it.
- Epoch = `newId(now)` per boot. Clients accept any new epoch even with lower rev.
- One rev for the whole module (data is shared). `PUT /order` bumps rev but pushes nothing.
- Version check and bump are one SQL statement (`WHERE id=? AND version=? AND deleted=0`); `changes===1` decides the winner.
- Private items: visible to owner and assignee; others get `not_found` (404), not 403. `visibleTo` = shared || owner || assignee.
- `isMine` = unassigned or assigned to caller. `show=mine` filters on it.
- Snapshots are shared-only: `buildSnapshot` filters `visibility === 'shared'`. Owner's private items reach the owner's tile only through `GET /items` (Tile.svelte merges `held`). Do not make snapshots include private items without rethinking viewer leakage.
- Snapshot zone = instance owner's saved zone; tile groups and counts use that zone. Unknown zone name → UTC (`zoneIn`, `makeZone`).
- Time: `host.now()` only; never `Date.now()`. Due stored as ISO instant. Bare `YYYY-MM-DD` due → 23:59 local that day (`endOfLocalDay`). `week` / `month` without due → end of ISO week (Sunday 23:59) / end of month 23:59, computed at create/update time (`impliedDue`), not dynamically.
- Monthly repeat keeps `anchor_day` (31 Jan → 28 Feb → 31 Mar); `addInterval` keeps local wall-clock time across DST.
- Repeat fields (`repeatEvery` 1..365, `repeatUnit`, `rotation` ≤12 unique) only allowed on `chores`. Both interval and unit required together.
- Completing a repeating chore spawns the next occurrence once; `spawned_id` guards re-spawn. Undo removes it only if still open and `version = 1`.
- Requests: `ownerId` null/absent → owner `system` (shared household item). Absent `visibility` → list default when `ownerId` set, else `shared`. Request-made items keep a tombstone (`deleted=1`) on delete/clear so requests cannot resurrect them; `purgeDone` keeps `source_key` rows.
- Request updates only apply fields the request changed (compare to `request_json`), so manual edits survive. A request without due never clears due.
- `todo.remove.request` deletes open items with that key across all owners.
- `clearDone` and deletes: items with `source_key` are tombstoned (`deleted=1`), others hard-deleted.
- Icons: key `^[a-z][a-z0-9-]{0,31}$` or a single extended-pictographic grapheme; else 422.
- URLs: http(s) only (`checkUrl`); titles trimmed, max 200; notes 2000; qty 40; icon 32.
- `*.svelte` module typings live in `env.d.ts`. Tile imports `server/buckets.js` (pure helpers, no server state) for bucketing on the client.
- Tile load: `/items` and `/users` only for owner (`isOwner`); non-owners must never call item routes (tested).
- Client: all data-changing controls carry `data-edit` and render only when `canEdit` (level edit AND owner); the server enforces permission regardless.

## Tests

- Run: `pnpm --filter @dash/module-todo test` (Vitest, `vitest run`); typecheck: `pnpm --filter @dash/module-todo typecheck`.
- `tests/helpers.ts`: `setup(instances?)` → `{host, router}` via `createMockHostWithSetup` / `createMockRouter`; `NOW` = 2026-11-18T09:00Z (Wed); `USERS` u1 Dana (admin, UTC), u2 Eli, u3 Fay; `as(userId, level)`; `add(router, userId, body)`; `listOf(router, userId, query)`.
- `tests/server.test.ts`: `runServerContractSuite` (module-kit).
- `tests/routes.test.ts`: routes, PUT /order, snapshots/events/rollover, GET /users.
- `tests/items.test.ts`: visibility, implicit due, validation, repeating chores, DST/anchor. `tests/buckets.test.ts`: buckets, period ends, addInterval.
- `tests/subitems.test.ts`, `tests/dated.test.ts` (incl. `queryPrivacy` contract case), `tests/handover.test.ts`: sub-items, dated answer, shopping hand-over.
- `tests/items.conflict.test.ts`: 409 on stale version, concurrent done, DELETE version in query.
- `tests/requests.test.ts`: create/remove/readLater request handlers.
- `tests/client.test.ts`: Tile and Detail component tests, `parseQuickAdd`; uses `runClientContractSuite`, `loadFixture` (`fixtures/*.json`), `identityT`, `mount`/`flushSync`, `settingsSchema`.
- `tests/reactive.svelte.ts`: `reactiveProps()` for changing props after mount (runes need `.svelte.ts`).
- Fixtures: `fixtures/tile.json` (snapshot, rev 7, UTC), `fixtures/detail.json`.

## Extend here

- New list: add to `TodoList` in `packages/contract/src/events.ts` (shared, orchestrator-only; now day|week|month|deadline|shopping|chores, `shopping` kept for requests only), then `LIST_ORDER`/`listLabel` in `client/model.ts` and `client/Detail.svelte`, `defaultVisibility` in `server/items.ts`, `m.todo.list.<id>` i18n, tests in `tests/items.test.ts`.
- New item field: add to `Item`, `Row` (DB), `COLUMNS`, `rowToItem`, `insert`, `toWire`, `WireItem`, `NewBody`/`PatchBody` `fields` in `server/index.ts`, `Patch`, `updateItem` SQL, `EditorValues` + `ItemEditor.svelte`. Needs a new migration (never edit migration 1 after shipping; migration 1 is "never shipped before" per its comment, so editing it is only safe before release). Test in `tests/routes.test.ts`.
- New route: `r.<method>(path, { level, body?, query? }, handler)` in `routes()`; wrap writes with `respond(host, userId, zone, changes)`; add a `view` route only for read-only or caller-state-only writes (list it in `viewWrites` of the contract suite).
- New bus subscription: add the event to `packages/contract` (shared), add handler under `on:` in `server/index.ts`, use `finish(host, changes, bump())` after a visible change; test in `tests/requests.test.ts`.
- Change snapshot content: `server/snapshot.ts` `buildSnapshot` + `SnapshotItem` in `manifest.ts` + `client/Tile.svelte` `data` derivation (owner path) + `fixtures/tile.json`; run client and server tests.
- New tile group/bucket: `Bucket` / `BUCKETS` / `BUCKET_RANK` in `manifest.ts` and `server/buckets.ts`, `GROUPS` in `client/model.ts`, `headerLabel` in `Tile.svelte`, `m.todo.bucket.<key>`.
- New i18n string: `t('m.todo.<key>', 'English fallback')` in the component; add the key to this doc's list only if it is a new prefix.
