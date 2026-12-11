# notifications (`modules/notifications`)

Notification centre: tile shows unread count + newest unread; detail shows history by day, filters, mark read, per-module mutes. Data lives in core; module uses privileged `host.notifications` and keeps only per-user revisions.

## Files

| Path (rel. to `modules/notifications/`) | Role |
|---|---|
| `manifest.ts` | id, tile sizes, event subscription, shared types `NotificationItem`, `Snapshot`, `ListPage`, `ReadResult`, `MutesState` |
| `server/index.ts` | `createNotificationsServer()`: setup, `on`, `onInstanceChange`, routes, snapshot build/push |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | count + up to 3/5 latest rows by tile height; nothing interactive |
| `client/Detail.svelte` | history by day, filters, mark read, load more, mute menu; read-only on shared pages |
| `client/format.ts` | `dayKey`, `formatDay`, `formatClock`, `formatDateTime`, `groupByDay`, `levelName`, `levelClass` (pure) |
| `env.d.ts` | `*.svelte` module declaration |
| `vitest.config.ts` | `moduleVitestConfig()` from `@dash/module-kit/vitest` |
| `fixtures/tile.json` | `Snapshot` fixture (epoch `boot-1`, rev 4, unread 3, 3 latest) for tile + contract suite |
| `tests/server.test.ts` | server contract suite + snapshot/route/instance tests |
| `tests/client.test.ts` | client contract suite + Tile and Detail tests |
| `tests/fake-notifications.ts` | in-memory `host.notifications` stand-in with core's semantics |
| `README.md` | human overview (kept in sync with this file) |
| `package.json`, `tsconfig.json` | scripts `test` (vitest run), `typecheck` (tsc --noEmit) |

## Interfaces

Manifest (`manifest.ts:default`): `id 'notifications'`, `version 0.1.0`, `icon 'note'`, `scope 'user'`, `multiInstance false`, tile `default {w:3,h:2} min {w:2,h:1} max {w:6,h:6}`, `settings`/`config` = `z.object({})`, `levels ['view']`, `jobs []`, `publishes []`, `subscribes ['notification.created']`, `outbound []`.

Types (manifest.ts):
- `NotificationItem` `{ id, moduleId, level: 'info'|'warn'|'critical', title, body, titleKey, bodyKey, vars, url, createdAt, readAt }`
- `Snapshot` `{ epoch, rev, unread, latest: Array<{ id, level, title, moduleId, createdAt }> }` (latest ≤ 5)
- `ListPage` `{ epoch, rev, items: NotificationItem[], next: string|null }`
- `ReadResult` `{ epoch, rev, unread }`
- `MutesState` `{ epoch, rev, mutes: Record<moduleId, ISO|'forever'> }`

HTTP routes (all level `view`; they touch only the caller's own state):

| Route | Body/query | Returns | Errors |
|---|---|---|---|
| `GET /list` | query `before` (≤40 chars), `unreadOnly` `'true'|'false'`, `moduleId` (module-id regex) | `ListPage` (page of 50, newest first) | 422 bad query; 500 if service missing |
| `POST /read` | `{ ids: 'all' \| string[] (≤500, each ≤64) }` | `ReadResult` | 422 bad body; 500 |
| `GET /mutes` | — | `MutesState` | 500 |
| `PUT /mutes` | `{ moduleId, hours: 1 \| 8 \| 24 \| 'forever' \| null }` | `MutesState` | 422 bad id/hours; 500 |

Both `POST /read` and `PUT /mutes` are listed in the server suite's `viewWrites`.

Bus:
- subscribes `notification.created`: payload used fields `{ userId, ... }` (test fake sends `{ id, userId, moduleId, level, title, createdAt }`). Core publishes it only for unmuted notifications, only to the owning user.
- publishes: none.

Host usage:
- `host.notifications` (privileged `NotificationRecord` service): `list(owner, {limit, unreadOnly?, moduleId?, before?})`, `markRead(owner, ids|'all')`, `unreadCount(owner)`, `getMutes(owner)`, `setMute(owner, moduleId, until|null)`.
- `host.instances()` (`ownerId`, `id`), `host.store` (`get/set/delete/keys`), `host.log`, `host.now()`.
- `newId(host.now())` for epoch; `createSnapshotPusher(host)` with `.push(instanceId, snapshot)` and `.forget(instanceId)`.
- Store keys: `rev:<userId>` → number (per-user revision). Only stored for users with an instance.
- Secrets: none. Settings: none. Jobs: none. Outbound: none.

Store/DB tables: none owned by the module (notifications and mutes are core's).

Snapshot push: to every instance of the owner (`pushFor`), only when `notification.created`, `/read` (owner has instance), `PUT /mutes` (owner has instance), or `onInstanceChange` (non-removed kinds, if service present).

Client components exported: `Tile` (props: `data: Snapshot`, `size`, `t`, `locale`), `Detail` (props: `data`, `isOwner`, `api`, `t`, `locale`, `timeZone`, `close`).

Client calls (Detail): `api.get('/list', query)` with `moduleId`, `unreadOnly`, `before`; `api.get('/mutes')`; `api.post('/read', {ids})`; `api.put('/mutes', {moduleId, hours})`. Hours sent for the menu: `'1h'|'8h'|'24h'` → 1/8/24, `'forever'`, `null` (off). No time is ever sent.

i18n keys (prefix `m.notifications.`): `unread`, `allRead`, `waiting`, `level.{info,warn,critical}`, `loadFailed`, `saveFailed`, `latest`, `history`, `filter.{module,allModules,level,allLevels,unreadOnly}`, `markAllRead`, `loading`, `empty`, `markRead`, `loadMore`, `mutes`, `noModules`, `muteModule` (`{module}`), `mute.{off,1h,8h,24h,forever}`, `mute.until` (`{time}`), `close`. Plus `t(n.titleKey, n.title, n.vars)` for notifications with a `titleKey`.

Server-side Snapshot/Routes also carry `epoch` + `rev` on every answer (`stampOf`).

## Flow

1. Create (core → bus): core `notify` → `notification.created` → `on` handler: no privileged service → warn and return; no instance for `event.userId` → return (no rev, no snapshot); else `bump` (rev+1, sync in-memory; `store.set` best effort) → `pushFor`.
2. `pushFor`: `buildSnapshot` → `host.instances()` filtered by owner → `pusher.push` each (no await after instance read).
3. `buildSnapshot`: read `{epoch, rev}` first → `getMutes` → `unreadCount` → for each muted module page unread with `eachUnread` and decrement → `latest` = first 5 unread from non-muted modules → `unread = max(0, …)`.
4. Mark read (`POST /read`): `markRead` → if owner has instance: `bump` then `pushFor`; else plain `buildSnapshot`. Answer `{epoch, rev, unread}`.
5. Mute (`PUT /mutes`): `muteUntil(hours, host.now())` → `setMute` → if owner has instance: `bump` + `pushFor` → answer `getMutes` with stamp.
6. List (`GET /list`): stamp → `list` with `limit 50` → `next` = `items[49].createdAt` if full page else null.
7. Setup: load all `rev:*` keys; delete keys whose owner has no instance; set `epoch = newId(now)` (new per boot).
8. Instance removed: `pusher.forget`; if owner has no other instance → delete rev from map and store.
9. Tile client: apply `pushed` only if `epoch` differs or `rev >= shown.rev`; rows = `rowsFor(size.h)`.
10. Detail client: on mount and on `data.epoch`/`data.rev`/filter change → `fetchPage(false)`; on epoch/rev change → `fetchMutes()`. Answers ignored if older `{epoch,rev}` (`fresh`) or superseded by newer request (`token`).
11. Load more: `fetchPage(true)` with `before = next`, appends.
12. Mark read: optimistic local update of `readAt` after `POST /read` resolves; error line on failure.

## Invariants / gotchas

- Revision is per user, in memory plus `rev:<userId>` store key; epoch changes every boot, so clients accept any rev from a new epoch. Keep both: a restart with lower rev must still be accepted.
- Stamp (`epoch`,`rev`) must be read before the first await in `buildSnapshot`: content may be newer than rev, never older.
- `bump` is synchronous and must run right after the change is visible (after awaited core call).
- Only owners with an instance get a stored rev or pushes; `/read` and `PUT /mutes` still change state for others but skip bump/push.
- Mutes: core stores a muted module's notifications already read and publishes no event for them. Mutes set later take earlier unread out of `unread` via paged subtraction (`MAX_PAGES` 100 × 100).
- `latest` excludes muted modules; `unread` excludes muted modules.
- `muteUntil`: `hours` → `new Date(now + h*3_600_000).toISOString()`; `'forever'` stored as the string `forever`; `null` removes the mute. Server clock only.
- Timed mutes that run out are not detected by a job: noticed on next push or pane reload (no job by design).
- Paging cursor is `createdAt` with `created_at < before`: same-millisecond rows at a page boundary can be skipped.
- `LIST_MAX` 100 is the privileged list page cap used internally; route `PAGE` is 50.
- Tile renders raw `n.title` only (snapshot has no `titleKey`); Detail translates via `titleKey`.
- Tile `rowsFor`: h≥4 → 5 rows, h≥2 → 3, else 0 (count only at 2×1).
- Detail on shared pages (`isOwner` false): no routes called; shows snapshot `latest` only. Viewers never see history or mute controls.
- `levelClass` maps unknown level to `info`; `levelName` returns unknown level as sent.
- Level filter in Detail is client-side on loaded items only; module filter goes to server.
- Mute menu options: modules come from notifications seen on loaded pages plus mute keys (`known`). Active timed mute shows a disabled `timed` option with `mute.until`; selecting `timed` is a no-op.
- Day grouping uses `en-CA` `YYYY-MM-DD` in the user's zone; `formatDay` formats the key at `T12:00Z` in UTC. Formatters are cached; unknown locale or zone falls back to UTC/default locale.
- Colour is never the only signal: level word is always rendered.
- Errors: `DashError('internal')` when `host.notifications` missing → routes answer 500; module still loads.
- Module uses only `@dash/contract`, `@dash/module-kit`, `@dash/ui` (lint-enforced).
- CSS custom props used: `--db-fg`, `--db-muted`, `--db-accent`, `--db-warn`, `--db-crit`, `--db-focus`, `--db-gap`, `--db-font-display`, `--db-font-heading`.
- Tile and Detail mark spans `data-user` (user text) and `data-value` (values).

## Tests

- Run: `pnpm --filter @dash/module-notifications test` (vitest run). Typecheck: `pnpm --filter @dash/module-notifications typecheck`.
- `tests/server.test.ts`: `runServerContractSuite(server, { moduleDir, viewWrites: ['POST /read','PUT /mutes'] })`; `createMockHostWithSetup`, `createMockRouter`; `host.setInstances`, `host.advance(ms)`, `host.pushed` (`{instanceId, data}`). Groups: snapshot (counts, rev, epoch, latest ≤5, isolation per user, mutes, paging of 150 muted unread, expired mute), routes (paging, translation keys, 422s, 500 without service), users without instance, instances (initial push, no duplicate push, setup cleanup, restart epoch).
- `tests/client.test.ts`: `runClientContractSuite(client, { moduleDir, tileFixture: 'tile' })`; `loadFixture`; `identityT`; `@testing-library/svelte`; fake API with spies. Groups: Tile (rows by size, empty/waiting, stale rev ordering, locale), Detail (day groups, keys, mark all/one, filters, load more cursor, mute forever/timed hours, muted-but-absent module, error lines, rev reload, shared page no-calls).
- `tests/fake-notifications.ts`: `installFakeNotifications(host)` → `{ api, rows, create(userId, moduleId, level, title, opts?) }`. Assigns `host.notifications`; `create` dispatches `notification.created` to `server.on` unless muted (muted rows stored read, no event). Same semantics as core per its doc comment.
- `fixtures/tile.json`: default fixture for the tile and contract suite.
- Time is deterministic via `createMockHostWithSetup({ now })` and `host.advance`.

## Extend here

- New route: add `r.get/post/put(path, { level: 'view', query|body: zod })` in `routes()` in `server/index.ts`; if it writes, call `bump(host, owner)` then `pushFor` when the owner has an instance; add a route test in `tests/server.test.ts`; a state-changing route at level `view` must be listed in the suite's `viewWrites`.
- New snapshot field: extend `Snapshot` in `manifest.ts`; fill in `buildSnapshot`; keep the stamp read first; update `fixtures/tile.json`; render in `client/Tile.svelte`; add test.
- New filter on history: add query field in `ListQuery` (server), pass to `service.list` (check fake's `list` honours it), wire into `fetchPage` in `client/Detail.svelte`; test in `client.test.ts` filter group.
- New mute duration: extend `MuteBody.hours` union, `muteUntil`, `HOURS` map and `<option>` list in `Detail.svelte`, i18n key `m.notifications.mute.<key>`; test in `server.test.ts` mute group and `client.test.ts` mute group.
- New i18n string: wrap in `t('m.notifications.<key>', 'English fallback')`; add to this file's key list.
- New level: change `NotificationItem.level` and `Snapshot.latest.level` types, `levelName`, `levelClass`, `LEVEL_NAMES`, Detail level `<option>`s, CSS `.warn/.critical` classes in both components.
