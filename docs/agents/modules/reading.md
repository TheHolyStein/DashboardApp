# reading (`modules/reading`)

Per-user book log with sessions, yearly goal, 30-day pages chart and optional Open Library ISBN lookup. Scope `user`, `multiInstance: false`, setting `goal`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, `settings` (`goal`), `midnight` job, `outbound openlibrary.org`; exports `STATUSES`, `BookView`, `Snapshot`, `Overview`, `Lookup` |
| `server/index.ts` | migration 1, setup, job, routes, snapshot building, ISBN lookup |
| `server/logic.ts` | `normalizeIsbn` (checksum), `cleanText`, `applyPatch` (status rules, pure) |
| `server/dates.ts` | `localDate(at, zone)`, `addDays`, `dayDiff`, `isDate` |
| `client/Tile.svelte`, `client/Detail.svelte` | tile (read-only), detail (log pages, status/rating, add + lookup, chart) |
| `fixtures/{tile,isbn,author}.json` | snapshot, Open Library book and author answers |
| `tests/{server,routes,logic,client}.test.ts` | contract suite, routes/lookup, pure logic, client suite + Detail interactions |

## Interfaces

| Method path | Level | Body / query | Returns |
|---|---|---|---|
| `GET /overview` | view (instance optional) | - | `Overview` |
| `POST /books` | edit | `{title, author?, totalPages, status?}` | `Overview` |
| `PATCH /books/:id` | edit | any of title, author, totalPages, currentPage, status, rating (null clears), startedOn, finishedOn | `Overview`; 404 foreign; 422 rules |
| `DELETE /books/:id` | edit | - | 204 (sessions deleted too) |
| `POST /books/:id/sessions` | edit | `{pages 1-5000, date?}` | `Overview`; 422 date/status/at end |
| `POST /books/:id/sessions/undo` | edit | - | `Overview`; reverses the newest session (finished -> reading, `finished_on` cleared); 422 none |
| `GET /lookup` | edit | query `isbn` | `Lookup {isbn,title,author,pages|null}`; 422 bad checksum, 404 unknown, 502 upstream |

DB: `m_reading_books(id, owner_id, title, author, total_pages, current_page, status, rating, started_on, finished_on, updated_at)`, `m_reading_sessions(id, book_id, owner_id, date, pages)`. Events: none. Snapshot (per owner instance): `{date, year, goal, finishedThisYear, pagesToday, reading[<=5]}`. i18n keys: `m.reading.*`.

## Flow

Write -> owner zone via `host.users()` -> DB -> `afterWrite`: build caller's `Overview`, `pushAll` (per instance: owner's data and `goalOf(instance.settings)`; pusher dedupes). `midnight` job (600 s) re-pushes so the date rolls over. Goal in `Overview` comes from the `x-dash-instance` header (default 12 without).

## Invariants / gotchas

- Privacy: the instance snapshot reaches every viewer of a shared page. Intended: books in status `reading` (title, author, pages), goal and counts. Never put want/abandoned books, ratings or dates in it.
- A session earlier than `started_on` moves `started_on` back (else finished < started breaks later patches).

- Always filter by `owner_id`; foreign ids give 404. Snapshots go only to the owner's instances.
- Session pages are clamped to `total - current`; reaching total sets finished + `finished_on = session date`. Sessions only for want/reading.
- `applyPatch`: to `reading` sets `startedOn`; to `finished` sets page = total and `finishedOn`; non-finished clears `finishedOn`; no future dates.
- Lookup: ISBN checked before any request; author keys must match `/authors/OL<n>A`; upstream text is cleaned (control chars, `<>`), capped; failed author fetch is logged, not fatal. Relies on host.http following the `/isbn/` redirect.
- Finished-this-year counts `finished_on` in the current local year.

## Tests

`pnpm --filter @dash/module-reading test`. Routes use `createMockHostWithSetup` with users u1 (Europe/Berlin), u2 and instance i1 (goal 2); lookup uses `host.respond` with fixtures.

## Extend here

New book field: migration id 2, extend `BookRow`/`toView`/`BookView`/zod/`applyPatch`, Detail, README, fixture. Delete a session: add route reversing `current_page`, then `afterWrite`.
