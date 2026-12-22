# Kanban (`modules/kanban`)

Shared household kanban: boards, ordered columns with optional WIP limit, cards moved by buttons, archive from the last column. Provides `dated.items`. Module id `kanban`, version 0.1.0, scope `shared`, `multiInstance: false`, `defaultLevel: edit`, `page: { order: 50 }`. No jobs, no network.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, page, `provides: ['dated.items']`, `publishes: ['query.changed']` |
| `server/index.ts` | `createServer()`: setup (pusher only), `onInstanceChange` (first push), routes, `answerDated`, `changed()` (publish + push + answer) |
| `server/repo.ts` | all SQL: `snapshotOf`, `mineOf`, board/column/card CRUD, `moveCard`, `archiveCard`, `datedCards` |
| `server/moves.ts` | pure `planMove` (left/right/up/down) and `shift` |
| `server/dates.ts` | `validDate`, `localMidnightUtc(date, zone)` |
| `server/model.ts` | DTO types, `COLORS`, `DIRS`, limits (shared with the client) |
| `server/migrations.ts` | migration 1: `m_kanban_boards`, `m_kanban_columns`, `m_kanban_cards` |
| `client/Page.svelte` | board tabs, "Edit board" mode, scroller of columns, live region, focus after a move |
| `client/Column.svelte`, `Card.svelte` | column header (count / WIP, warning), settings form, card with move/edit/archive/delete buttons |
| `client/store.svelte.ts` | `KanbanStore`: snapshot from push or newest mutation answer (sequence), failure state |
| `client/Tile.svelte`, `Detail.svelte`, `format.ts` | tile (counts for every board + `GET /mine`), read-only detail, helpers |
| `tests/` | `boards.test.ts` (routes, dated), `moves.test.ts`, `client.test.ts`, `server.test.ts` (contract) |

## Interfaces

Routes (`/api/m/kanban`): GET `/view` (view), GET `/mine` (view; caller's assigned cards `{count, cards}`), POST `/boards` `{name, columns?}` (answers `{id, snapshot}`), PATCH/DELETE `/boards/:id`, POST `/boards/:id/columns` `{name, wip?}`, PATCH `/columns/:id` `{name?, wip?}`, POST `/columns/:id/move` `{dir: left|right}`, DELETE `/columns/:id` (cards go to the previous column, the next for the first; last column cannot go: 422), POST `/columns/:id/cards`, PATCH `/cards/:id`, POST `/cards/:id/move` `{dir}`, POST `/cards/:id/archive` (422 unless in last column), DELETE `/cards/:id` (204). All except the two GETs are `edit`. GET `/archived` (view: archived cards `{id, boardId, title, archivedAt}`, newest first), POST `/cards/:id/restore` (edit: back to the end of the board's first column). Archiving keeps the newest 200 archived cards per board (older ones are deleted). The three create routes (board, column, card) answer `{id, snapshot}`, other writes the new snapshot, deletes 204.

Snapshot: module-wide `push(null, {boards: [{id, name, columns: [{id, name, wip, cards: [{id, title, notes, assigneeId, due, color}]}]}]})`. Household data: no private content. Archived cards are not included.

`dated.items`: cards with `due` (local date `YYYY-MM-DD`) as all-day at local midnight of the asker's zone; `done` = card is in the last column; `href: '?p=kanban'`; `creatorLabel` = assignee name. Every write publishes `query.changed {name:'dated.items', source:'kanban'}`.

Limits: 10 boards, 12 columns per board, 500 open cards per board, WIP 1..99.

## Flow

Page mounts: snapshot from `data` (or `GET /view`). Button move -> `POST /cards/:id/move` -> answer replaces state -> focus goes to the same direction button on the moved card (or the card). SSE push of the same snapshot keeps other clients live.

## Invariants / gotchas

- Column limit input is `type=number`: Svelte binds a number/null, so coerce with `String(wip ?? '')` before trimming.
- The page loads the archive on demand (not in the snapshot).
- Positions are renumbered 0..n per column on each move; ordering `pos, id`.
- Due is a date, not an instant; never convert with `new Date(due)` in the client (format with timeZone UTC, see `dueInstant`).
- Household visibility is intended, so `runServerContractSuite` runs without `queryPrivacy`.
- Assignee ids are validated against `host.users()`.
- No `Date.now()`: the page uses the `now` prop for "overdue".

## Tests

`pnpm --filter @dash/module-kanban test`; `pnpm check:module kanban`.

## Extend here

New card field: migration 2 (never edit 1), `repo.ts` select/insert/update, `model.ts` CardDto, `CardBody` in `server/index.ts`, `Card.svelte` editor. New colour: `COLORS` + `COLOR_VAR` + `m.kanban.color.*` key.
