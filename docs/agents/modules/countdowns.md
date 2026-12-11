# Countdowns (`countdowns`)

Next countdowns and birthdays of the instance owner: days left, birthdays with the age reached. Multi-instance, scope `shared`.

## Files

| Path (under `modules/countdowns/`) | Role |
|---|---|
| `manifest.ts` | id, tile sizes, `settings` zod schema, `Snapshot`, `ItemList`, `WireItem`, `showsKind`, `defineManifest` |
| `server/index.ts` | `createServer()`: migration 1, `setup`, `refresh` job, `countdown.request` handler, `/items` routes, `pushAll` |
| `server/items.ts` | date math, zone-local day/hour, `wireOf`, `snapshotFor`, `visibleItems`, `allItems`, row CRUD, `upsertBySource` |
| `client/Tile.svelte` | read-only tile; owner also fetches `GET /items` |
| `client/Detail.svelte` | owner list, add, delete; non-owner sees snapshot only |
| `client/format.ts` | `formatDay`, `countdownWords`, `newer` (epoch/rev ordering) |
| `client/index.ts` | `export default defineClient({ manifest, Tile, Detail })` |
| `env.d.ts` | `*.svelte` module declaration |
| `fixtures/tile.json`, `fixtures/detail.json` | `Snapshot` fixtures (epoch, rev 3, 3 items) |
| `tests/items.test.ts` | date math, snapshot, routes, ordering, `countdown.request`, reminders, settings |
| `tests/client.test.ts` | client contract suite + Tile, owner Tile, Detail behaviour |
| `tests/server.test.ts` | `runServerContractSuite` |
| `tests/reactive.svelte.ts` | `reactiveProps` helper (runes outside `.svelte` files) |
| `package.json`, `tsconfig.json`, `vitest.config.ts` | `test`, `typecheck` scripts; `moduleVitestConfig()` |
| `README.md` | human summary |

## Interfaces

**Manifest** (`manifest.ts`): `id` countdowns; `version` 0.1.0; `icon` timer; `scope` shared; `multiInstance` true; `tile` default 3x2, min 2x1, max 6x6; `levels` view, edit; `config` empty object.

**Settings** (per instance): `max` int 1-10 default 4 (label "Show up to"); `show` enum `all|birthdays|countdowns` default `all`.

**Jobs:** `refresh`, intervalSec 3600, mode `always`, per `module`.

**Bus:** publishes none. Subscribes `countdown.request` (fields used: `at` (YYYY-MM-DD or parseable instant), `title`, `sourceKey`).

**Store keys:** `reminded` (map `key -> day`), `rev` (integer).

**DB:** `m_countdowns_items` (migration id 1): `id` PK, `owner_id` (NULL = household), `visibility` private|shared, `kind` countdown|birthday, `title`, `icon`, `date` (YYYY-MM-DD), `year_of_birth`, `yearly` 0/1, `source_key` UNIQUE, `created_at`. Index `m_countdowns_items_owner (owner_id, visibility)`.

**Secrets:** none. **Outbound:** none. **Settings/config env:** none.

**Notifications** (`host.notify`): `titleKey` `m.countdowns.notify.today` (birthday today) or `m.countdowns.notify.soon` (vars `title`, `days`); body `m.countdowns.notify.turns` with `Turns N` (only when `turns` not null). `dedupeKey` `<itemId>:<occurrence>:<before>`; `userIds: [ownerId]` only for private owned items.

**HTTP routes** (`server/index.ts` `routes`):

| Method path | Level | Body | Answer |
|---|---|---|---|
| GET `/items` | view | - | `ItemList` `{epoch, rev, items: WireItem[]}`; caller's own + shared, `days >= 0`, sorted `byNext` |
| POST `/items` | edit | `NewItem` | `WireItem & {epoch, rev}` |
| PATCH `/items/:id` | edit | `PatchItem` | `WireItem & {epoch, rev}` |
| DELETE `/items/:id` | edit | - | `undefined` (204) |

Errors: `DashError` `invalid` (422 per tests) for bad date fit; `not_found` (404) for hidden or missing; `forbidden` (403) for visible but not editable; `upstream` if POST readback fails.

**NewItem:** `kind` (required), `title` trim 1-80 (required), `icon?` (ICON_KEYS), `date` (required, real calendar day), `yearly?`, `visibility` default `private`.
**PatchItem:** all optional: `title`, `icon`, `date`, `yearly`, `visibility`.

**WireItem:** `id, kind, title, icon, date, yearly, yearOfBirth, visibility, mine, nextDate, days, turns`. `mine` replaces owner id (never sent).

**Snapshot** (pushed per instance): `{ epoch, rev, items: [{ id, title, icon, date (=nextDate), days, kind, turns }] }`. Shared items only, `days >= 0`, sorted, sliced to `max`, key order fixed.

**Client components** (`client/index.ts`): `Tile` (props `TileProps<Snapshot, Settings>`: uses `data, stale, t, locale, isOwner, api, settings`); `Detail` (`DetailProps<Snapshot, Settings>`: uses `data, level, isOwner, api, t, locale`). Detail API calls: `GET /items`, `POST /items`, `DELETE /items/:id`. Tile API call: `GET /items` (owner only).

**i18n keys** (fallbacks in parentheses): `m.countdowns.detail` (Countdowns), `.title` (Countdowns on tile; Title on form), `.empty` (Nothing coming up), `.loading` (Loading), `.today` (Today), `.tomorrow` (Tomorrow), `.days` (days), `.turns` (turns), `.sharedBy` (Shared), `.delete` (Delete), `.kind` (Kind), `.kindCountdown`, `.kindBirthday`, `.birthDate` (Birth date), `.date` (Date), `.shared` (Show to everyone), `.add` (Add), `.failed` (Could not save.), `.notify.today`, `.notify.soon`, `.notify.turns`.

## Flow

1. Add item (Detail): `POST /items` -> `assertDateFits` (birthday must be before owner-zone today; non-yearly countdown must not be before today) -> `insertItem` -> `bump(host)` (sync `rev++`, store save best effort) -> `pushAll` -> read back -> respond with `WireItem` + stamp.
2. Edit: `editableOrThrow` (hidden -> 404, not editable -> 403) -> `updateItem` -> bump -> pushAll. Household items (`owner_id` NULL) forced `shared`; admins only.
3. Delete: same guard -> `deleteItem` -> bump -> pushAll; 204.
4. `countdown.request`: date = `at` if `isDate`, else `dayOf(parsed instant, homeZone)`; unparseable -> warn, return. `upsertBySource` (ownerId null, shared, kind countdown, icon timer, title or "Countdown") -> bump -> pushAll.
5. `refresh` (hourly): drop non-yearly countdowns with `date < today` (owner-zone, household uses admin zone) in one transaction -> bump if any -> for each birthday at local hour >= 08 send reminders where `occurrence - before == today` (before in [0, 7]) unless `reminded` has key -> prune `reminded` entries older than home-zone today - 2 days -> persist `reminded` if changed -> `pushAll`.
6. `pushAll`: `host.instances()` + `host.users()` -> one `allItems` read -> per instance zone of owner, settings parsed (fallback defaults) -> `pusher.push(inst.id, {epoch, rev, ...snapshot})`.
7. `onInstanceChange`: removed -> `pusher.forget`; otherwise `pushAll`.
8. Client Tile: pushed snapshot kept via `newer()`; owner additionally `GET /items` on every snapshot change, filters by `settings.show`, slices `settings.max`; owner list wins over snapshot when loaded.
9. Client Detail: non-owner shows snapshot only, no route calls. Owner: `load()` on mount; add/remove run under `serial()` and reload list after success.

## Invariants / gotchas

- `rev` is module-wide (not per owner), bumped synchronously right after the write; `epoch` = `newId(now)` at `setup`, so a restart always wins on the client even with lower rev. Snapshot and `/items` have independent `{epoch, rev}`; do not mix them on the client.
- Snapshot goes to every viewer of a shared page: it must never contain private items (test "pushed snapshot carries no private items"). Owner private items come only from `GET /items`.
- Dates are `YYYY-MM-DD` strings; date math on strings with `Date.UTC`/`T00:00:00Z`, never `Date.now()`. Local day/hour via `Intl.DateTimeFormat` (`partsIn`); unknown zone falls back to UTC instead of throwing. Time comes from `host.now()`.
- Feb 29 yearly items map to Feb 28 in non-leap years (`occurrenceIn`).
- Birthdays: `yearly` forced true, `yearOfBirth` = year of `date`; `turns = nextDate.year - yearOfBirth`. Birthday date must be strictly before today.
- Non-yearly countdowns cannot be created or moved into the past; they are removed by the job the day after they pass (`date < today`).
- `nextOccurrence` returns `date` for non-yearly items even when passed; `wireOf.days` may be negative, and lists filter `days >= 0`.
- Reminder dedupe: `reminded` store key persists across restarts; keys pruned by occurrence-day window; send only once local hour >= 08.
- Household items (`countdown.request`) have `owner_id` NULL and follow the first admin's zone; `canEdit` for them requires admin role.
- `upsertBySource` conflict on `source_key` updates only `title` and `date`.
- `title` is trimmed and capped at 80 in schemas; `countdown.request` title capped via `slice(0, 80)`.
- Icons validated by `z.enum(ICON_KEYS)` from `@dash/contract`; defaults: countdown `timer`, birthday `calendar`.
- Client: `Detail` and `Tile` use `$state.raw` and `$effect.pre` to apply pushes via `newer()`; a stale push (lower rev, same epoch) is ignored. Errors from async calls are caught into `failed` (svelte:boundary does not catch them).
- Every visible string via `t(key, fallback)`; `identityT` is used in tests.

## Tests

- Run: `pnpm --filter @dash/module-countdowns test` (Vitest, `moduleVitestConfig()`); typecheck `pnpm --filter @dash/module-countdowns typecheck`.
- `tests/items.test.ts`: `createMockHostWithSetup(server, { now, prepare })` with users `u1` (admin, UTC) and `u2` (member, Europe/Berlin), instance `i1` owned by `u2`; `createMockRouter(server, host)`; helpers `edit(userId)`, `view(userId)`, `runRefresh(host)`; `TODAY = 2026-11-28`, now `2026-11-28T09:00:00Z`.
- `tests/client.test.ts`: `runClientContractSuite(client, { moduleDir, tileFixture: 'tile', detailFixture: 'detail' })`; `loadFixture<Snapshot>(moduleDir, 'tile')`; `fakeApi()` rejects unexpected calls; `show(component, props)` mounts; `settle()`; `wire()` builds `WireItem`; `common` props.
- `tests/server.test.ts`: `runServerContractSuite(server, { moduleDir })` (no `happyHttp`, no `viewWrites`).
- `tests/reactive.svelte.ts`: `reactiveProps()` for props changed after mount.
- Fixtures: `fixtures/tile.json` and `fixtures/detail.json` are identical `Snapshot` (epoch `00000000-0000-7000-8000-000000000001`, rev 3).

## Extend here

- New item field: add to `NewItem`/`PatchItem` (`server/index.ts`), column in migration (new migration id 2; never edit id 1), `Item`/`Row`/`COLUMNS`/`INSERT_SQL`/`insertParams`/`updateItem` in `server/items.ts`, `WireItem` in `manifest.ts`; test in `tests/items.test.ts`.
- New tile setting: add to `settings` in `manifest.ts` with `.meta({ label, help })`, use in `snapshotFor` view or Tile filter; add `t` key; test with `settingsOf`/`snapshotFor` in `tests/items.test.ts` and Tile in `tests/client.test.ts`.
- New reminder rule: edit `REMIND_BEFORE_DAYS` / `REMIND_HOUR` in `server/index.ts`; keep the dedupe key stable; update `tests/items.test.ts` "birthday reminders".
- New route: `r.<method>('/path', { level: 'view'|'edit', body? }, handler)` in `routes()`; mutations call `bump(host)` then `await pushAll(host)`; add to `tests/items.test.ts`; if non-GET at level view, list in `tests/server.test.ts` option `viewWrites`.
- New event subscription: add name to `subscribes` in `manifest.ts`, handler under `on` in `server/index.ts`; test via `router`/host in `tests/items.test.ts`.
- New i18n string: use `t('m.countdowns.<key>', 'English')` in component or `titleKey`/`bodyKey` + `vars` in notify.
