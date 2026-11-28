# Notes (`notes`)

Shared notes on a board. The tile shows the pinned notes first, then the newest (`max` of them). The detail pane lists
the whole board and lets the owner add, edit, pin and delete notes.

## Settings (per instance)

- `boardId`: `shared` (default, everybody sees and edits the notes) or `private` (the instance owner's own board).
- `max`: notes on the tile, 1 to 10 (default 3).

## Data

- Table `m_notes_notes`: one row per note with a board id (`shared` or `user:<owner id>`), author, plain text (at most
  2000 characters), colour (`default`, `accent`, `ok`, `warn`), pinned flag, version and timestamps.
- Snapshot per instance: `{ epoch, rev, board, hidden, total, notes }`. Texts are cut to 280 characters.

## Routes

- `GET /notes` (view), `POST /notes`, `PATCH /notes/:id`, `DELETE /notes/:id?version=` (edit). All need the instance header.
- Every change carries the note's `version`. A stale version answers 409 with the current note.

## Rules

- Note text is plain text. The browser renders it as text nodes and `http(s)` links only, never as HTML.
- `@handle` in a new note on the shared board notifies each mentioned user once (not the author). The notification text
  names no note, so it reveals nothing about the board. Edits and private boards do not notify.
- A private board is visible only to its owner. Its snapshot carries no notes (`hidden: true`), so a shared page never
  shows it. Its notes are read in the detail pane by the owner only.
- A shared page (`isOwner` false) shows the snapshot read-only and calls no route.

## Accepted trade-offs (controller rulings)

- A private board's tile shows no notes, not even to its owner: snapshots go to every viewer of the page, and the
  platform has no owner-only snapshot. The owner reads the notes in the detail pane.
- Mentions on a private board do not notify anybody.
- Any edit-level user may edit and delete any note on a shared board. The brief imposes no author check.

## Limits

- Snapshots carry only the first notes and cut text; the detail pane loads the rest.

## Files

- `manifest.ts`: settings, types, tile sizes.
- `server/index.ts`: migration, setup, routes, mention notifications. `server/notes.ts`: table access and snapshots.
  `server/text.ts`: text checks, mentions, excerpts.
- `client/`: `Tile.svelte`, `Detail.svelte`, `NoteCard.svelte`, `model.ts` (revision order, link splitting).
- `fixtures/tile.json`: the snapshot used by the contract suites.
- `tests/`: contract suites and route and component tests. Run `pnpm --filter @dash/module-notes test`.
