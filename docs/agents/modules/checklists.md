# Checklists (`modules/checklists`)

Shared checklist templates, runs (snapshot of items) and history. Module id `checklists`, v0.1.0, scope `shared`, no settings/jobs/events.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile 3x2 (min 2x1, max 6x4), empty settings |
| `server/index.ts` | migration 1, routes, shared snapshot push |
| `server/logic.ts` | pure: `progress`, `snapshotItems`, `durationSec`, `moveBy` |
| `server/types.ts` | `Snapshot`, `TemplateDto`, `RunDto`, `RunItem`, `HistoryDto`, `HISTORY_LIMIT` (20) |
| `client/Tile.svelte` | active runs with progress bars, else launcher buttons (`data-edit`) |
| `client/Detail.svelte` | runs (ChecklistRow), template editor, history, example-template empty state |
| `client/examples.ts` | `exampleTemplates(t)`: three translatable starter templates |
| `fixtures/tile.json` | sample `Snapshot` |
| `tests/` | `server.test.ts` (contract), `routes.test.ts`, `logic.test.ts`, `client.test.ts` |

## Interfaces

Snapshot (pushed with `null` instance, also returned by every mutating route): `{ templates: [{id,name,icon,items:[{id,label,section}]}], runs: [{id,templateId,name,startedAt,startedBy,items:[+doneBy,doneAt]}], history: [{id,name,startedAt,finishedAt,durationSec,done,total}] }`.

Routes: `GET /state` (view); edit: `POST /templates`, `PUT /templates/:id` (body `{name, icon?, items:[{id?,label,section}]}`), `DELETE /templates/:id` (204), `POST /templates/:id/move {dir}`, `POST /templates/:id/start`, `POST /runs/:id/tick {itemId, done}`, `POST /runs/:id/reset` (untick all), `POST /runs/:id/finish`, `DELETE /runs/:id` (abandon, 204).

DB: `m_checklists_templates` (items JSON, position), `m_checklists_runs` (items JSON, `finished_at` NULL = active).

## Flow
Start copies template items into a run row. Tick read-modify-writes the run's JSON items, stamping `doneBy` (user name via `host.users()`) and `doneAt` (`host.now()`). Finish sets `finished_at` and prunes finished rows beyond 20. Abandon deletes the active run.

## Invariants / gotchas
- Section items cannot be ticked (404). Tick/finish on a finished run: 404.
- Ids for new template items come from `newId(host.now())`; editing re-sends the full item list.
- Detail keeps an optimistic copy from route responses until the next pushed snapshot.
- `host.users()` is async: await it BEFORE reading run JSON; read-modify-write must not yield (concurrent ticks would be lost otherwise).
- Caps: 20 active runs (`MAX_RUNS`), 100 templates (`MAX_TEMPLATES`), 422 beyond; Detail disables Start/New and shows a message.

## Tests
`pnpm --filter @dash/module-checklists test`: routes (CRUD, reorder, snapshot isolation, ticks, 20-run limit, 403/422/204), logic, client interactions.

## Extend here
Per-user runs would need `scope: 'user'` and owner-scoped snapshots; run notes or abandoned-run history need a status column.
