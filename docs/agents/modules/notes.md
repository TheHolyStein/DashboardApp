# notes

Shared notes on a board (or a private board per owner). Tile: pinned first, then newest, `max` notes from a pushed snapshot. Detail: full board, owner edits.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, settings zod schema, `NOTE_COLORS`, `WireNote`, `NoteList`, `SnapshotNote`, `Snapshot` types, tile sizes |
| `server/index.ts` | `createServer()`: migration 1, `setup`, `onInstanceChange`, routes, `pushAll`, `commit`, `notifyMentions` |
| `server/notes.ts` | `NoteRow`, board ids, `wireOf`, DB access (`listBoard`, `findNote`, `insertNote`, `updateNote`, `deleteNote`), `snapshotOf` |
| `server/text.ts` | `NoteText` zod field, control-char check, `mentionedHandles`, `excerpt`, `MAX_TEXT`, `SNAPSHOT_TEXT` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | snapshot-only tile; ignores older snapshots via `newer` |
| `client/Detail.svelte` | owner: loads `/notes`, add/edit/pin/delete; shared page: snapshot read-only |
| `client/NoteCard.svelte` | one note; text nodes and http(s) anchors only |
| `client/model.ts` | `newer(held, incoming)`, `segments(text)` link splitter |
| `env.d.ts` | `*.svelte` module declaration |
| `fixtures/tile.json` | snapshot fixture (`tileFixture: 'tile'`), rev 7, 4 notes, 3 shown |
| `tests/client.test.ts` | client contract suite + NoteCard/Detail/Tile behaviour |
| `tests/routes.test.ts` | route behaviour: create, validation, 409, mentions, private board, snapshot order |
| `tests/server.test.ts` | server contract suite (`runServerContractSuite`) |
| `README.md`, `package.json`, `tsconfig.json`, `vitest.config.ts` | docs, package `@dash/module-notes`, TS and vitest config |

## Interfaces

Manifest: `id: notes`, `version 0.1.0`, `icon: note`, `scope: shared`, `multiInstance: true`, `levels: [view, edit]`, `jobs/publishes/subscribes/outbound: []`. Tile `default {w:3,h:3}`, `min {w:2,h:2}`, `max {w:8,h:8}`. `config: {}`.

Settings (per instance):
- `boardId`: enum `shared` | `private`, default `shared`.
- `max`: int 1..10, default 3.
- Invalid stored settings fall back to defaults (`settingsOf`).

HTTP (all `instance: 'required'`, all under instance header):

| Route | Level | Returns / errors |
|---|---|---|
| `GET /notes` | view | `NoteList` `{epoch, rev, board, notes[]}`; 404 if instance missing or private board not owned by caller |
| `POST /notes` body `{text, color?}` | edit | `NoteList`; 422 bad text; 404 as above; 403 for view level |
| `PATCH /notes/:id` body `{version, text?, color?, pinned?}` | edit | `NoteList`; 404 note not found; 409 `conflict` with `details.note` (current WireNote) |
| `DELETE /notes/:id` (query `version`) | edit | `NoteList`; 404 not found; 409 stale version with `details.note` |

`WireNote`: `{id, text, color, pinned, authorId, authorName, version, createdAt, updatedAt}`.

Snapshot (pushed per placed instance via `createSnapshotPusher`): `{epoch, rev, board, hidden, total, notes: SnapshotNote[]}`.
- `SnapshotNote`: `{id, text (<=280 code points, `…` when cut), color, pinned, authorName}`.
- Private board: `{hidden: true, total: 0, notes: []}`, no notes ever.

Notifications: `host.notify({ level:'info', title:'You were mentioned in Notes', titleKey:'m.notes.notify.mention', userIds })`. Only from POST, only shared board, only mentioned users other than author.

DB: migration `id: 1` creates table `m_notes_notes` (`id` TEXT PK, `board_id`, `author_id`, `text`, `color`, `pinned` INT 0/1, `version` INT default 1, `created_at`, `updated_at`) and index `m_notes_notes_board (board_id, pinned, created_at)`. Board ids: `shared` or `user:<ownerId>`.

Store: key `rev` (number), via `host.store.get/set`. No secrets.

i18n keys (fallbacks in parentheses in code): `m.notes.title`, `loading`, `private`, `privateOther`, `empty`, `more`, `pinned`, `loadFailed`, `failed`, `changed`, `gone`, `text`, `color`, `color.<default|accent|ok|warn>`, `add`, `edit`, `save`, `cancel`, `pin`, `unpin`, `delete`, `notify.mention`.

Client exports: `default defineClient(...)`; components `Tile`, `Detail`, `NoteCard` (props `text, color, pinned, author, pinLabel, time`).

Theme tokens used: `--db-fg`, `--db-muted`, `--db-surface`, `--db-surface-2`, `--db-border-color`, `--db-radius`, `--db-gap`, `--db-accent`, `--db-ok`, `--db-warn`, `--db-focus`, `--db-font-heading`.

## Flow

1. Boot: `setup` reads `rev` from store (or 0); `epoch = newId(host.now())`; creates `pusher`.
2. Instance added/changed: `onInstanceChange` → `pushAll` (builds snapshot per instance). Removed: `pusher.forget`.
3. `pushAll`: `stamp()` read before first await → `host.instances()` + `host.users()` → `snapshotOf` per instance → `pusher.push`.
4. Write (POST/PATCH/DELETE): `boardFor` (404 unless `canUseBoard`) → parse body with `parse()` → `host.users()` → check version → DB write.
5. `commit`: `bump()` rev synchronously right after write → `listOf` answer → `beforeFinish` (mentions) → `finish`.
6. `finish`: `persistRev` started before any await (keeps write order) → `pushAll` (errors logged) → await persist.
7. Client Tile: applies pushed snapshot through `newer`; no route calls.
8. Client Detail (owner): `onMount` → `load()` GET `/notes`; `$effect` reloads when pushed `rev` > held rev or epoch differs; mutations go through `serial()` `change()`; 409/404 → hint + reload; other error → alert. Edit/pin/delete read `version` from held list at action time.
9. Shared page (`isOwner` false): Detail renders `pushed` read-only; no route call.

## Invariants / gotchas

- `rev` is one counter for all notes data. Bump synchronously after the SQLite write, before any await. Snapshots read `{epoch, rev}` before their first await (`stamp()`).
- New epoch (restart) always wins on the client even with lower rev; within an epoch only `rev >=` is applied (`newer`).
- `parse()` validates inside the handler, after the instance check: a caller who cannot see the instance gets 404, not 422. Do not move to route `body:` schemas.
- Private board: visible only to owner (`canUseBoard`); others get the same 404 as a missing instance. Snapshot never carries notes. Mentions never notify on private boards.
- Text: trimmed, 1..2000 code points, control chars refused except tab and LF. Rendered as text nodes; only `http(s)` with non-empty hostname becomes `<a>` (`segments`). Never `{@html}`.
- Trailing `.,;:!?)]` stripped from link addresses.
- Mentions: regex `mentionedHandles`, lowercased, unique, max 20, matched against `users[].handle` lowercased. Title carries no note text (privacy).
- Edits do not notify. Only POST notifies.
- Accepted trade-off: any edit-level user may edit/delete any note on the shared board (no author check).
- Accepted trade-off: private board tile shows no notes, even to owner; owner reads them in Detail.
- Snapshot text cut at 280 code points; detail loads full text. `total` counts all board notes.
- Sort order everywhere: `pinned DESC, created_at DESC, id DESC`.
- Migrations: never edit shipped migration id 1; add id 2+.
- Client Tile: at container width <=180px only first note visible (`li:nth-child(n+2)` hidden).
- `color` on PATCH is accepted by the server; the client UI only sends `text` and `pinned`.
- Times stored as ISO strings from `host.now()`; display via `Intl.DateTimeFormat` with `timeZone` prop.

## Tests

- Run: `pnpm --filter @dash/module-notes test` (vitest run). Typecheck: `pnpm --filter @dash/module-notes typecheck`.
- `tests/server.test.ts`: `runServerContractSuite(server, { moduleDir })`.
- `tests/client.test.ts`: `runClientContractSuite(client, { moduleDir, tileFixture: 'tile' })` plus NoteCard XSS/link tests, Detail read-only and conflict tests, Tile private-board test. Uses `@testing-library/svelte`, `identityT` from `@dash/ui`, `loadFixture`.
- `tests/routes.test.ts`: helpers `createMockHostWithSetup`, `createMockRouter(server, host, { canView })`, `host.setUsers`, `host.setInstances`, `host.pushed`, `host.notified`, `host.advance(ms)`. Calls `router.call(method, path, { level, body|query, user, instance })`.
- Fixture `fixtures/tile.json` is the Tile/Detail input and contract snapshot.

## Extend here

- New note field (e.g. tag): add column in a new migration `id: 2` (`ALTER TABLE m_notes_notes ADD COLUMN ...`); extend `NoteRow`, `COLUMNS`, `insertNote`, `updateNote`, `wireOf` in `server/notes.ts`; extend `NewBody`/`PatchBody` in `server/index.ts`; `WireNote` in `manifest.ts`; UI in `client/Detail.svelte`; add route test in `tests/routes.test.ts`; update `fixtures/tile.json` if snapshot changes.
- New setting: add field to `settings` in `manifest.ts` (use `.meta({label, help})`); read via `settingsOf(inst.settings)`; add to `pushAll` / `boardFor` as needed; test in `tests/routes.test.ts`.
- New colour: add to `NOTE_COLORS` (manifest); add CSS `.note[data-color='x']` in `client/NoteCard.svelte`; add `COLOR_LABEL` entry and `m.notes.color.x` key in `client/Detail.svelte`.
- New route: `r.<method>(path, { level, instance: 'required' }, handler)` in `routes(r, host)`; call `boardFor(req)` first; for writes follow `bump()`/`commit()` pattern; add a case to `tests/routes.test.ts`.
- New i18n string: `t('m.notes.<key>', 'English fallback')` in the Svelte file; keep keys under `m.notes.`.
