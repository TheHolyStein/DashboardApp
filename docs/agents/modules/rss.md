# rss (News feeds)

Headlines from RSS 2.0, Atom 1.0 and RSS 1.0 (RDF) feeds; tile + reader detail; per-user read state. Module id `rss`, tables `m_rss_*`.

## Files

Area root: `modules/rss/`

| Path | Role |
|---|---|
| `manifest.ts` | `defineManifest` (id, tile sizes, levels, job, bus decl), zod `settings`, `httpUrl`, shared types |
| `server/index.ts` | `default createServer()`: migrations, setup, instance hooks, fetch job, routes, storage logic |
| `server/parse.ts` | `parseFeed` (RSS/Atom/RDF to `ParsedItem[]`), `decodeFeedBytes`, `MAX_ITEMS_PER_FEED` |
| `server/sanitize.ts` | `cleanText` (HTML to plain text), `safeHttpUrl` (resolve, http(s) only) |
| `server/images.ts` | `storeRemoteImage`, `sniffImage`, `imgKey`/`thumbKey`, WebP re-encode via sharp |
| `client/index.ts` | `defineClient({manifest, Tile, Detail, Settings})` default export |
| `client/Tile.svelte` | Tile: newest headlines, unread dot, click marks read and opens detail |
| `client/Detail.svelte` | Reader list (up to 100), mark read, read later, broken-feed notice |
| `client/Settings.svelte` | Feed rows (url, name, Test, Remove), count, showImages, showSummary |
| `client/format.ts` | `imageSrc`, `relativeTime`, `safeLink`, `accepts` (stamp ordering) |
| `package.json` | deps: fast-xml-parser, sanitize-html, sharp, zod; test and typecheck scripts |
| `vitest.config.ts`, `tsconfig.json`, `env.d.ts` | module-kit vitest config; tsconfig base; `*.svelte` decl |
| `README.md` | Human summary of behaviour (kept in sync with this file) |
| `fixtures/` | `rss2.xml`, `atom.xml`, `rdf.xml`, `latin1.xml`, `hostile.xml` (entity bomb, 10k lines), `tile.json` (sample snapshot) |
| `tests/` | `parse.test.ts`, `sanitize.test.ts`, `server.test.ts`, `client.test.ts` (see Tests) |

## Interfaces

Manifest: id `rss`, name "News feeds", version 0.1.0, icon `rss`, scope `user`, multiInstance true, levels `['view','edit']`, outbound `[{kind:'publicUrl'}]`, tile default 4x3 / min 2x2 / max 8x8, staleAfterSec 7200, config `{}`.

Settings (zod, `manifest.ts:settings`):
- `feeds`: array 1..10 of `{url: httpUrl, title: string<=80}`, default `[]` (empty = needsSetup)
- `count`: int 1..30, default 8
- `showImages`: bool, default false
- `showSummary`: bool, default true
- `httpUrl`: trimmed, <=500 chars, `new URL` protocol http/https

Snapshot (tile push): `Stamp & ({needsSetup:true} | {items: TileItem[]})`.
- `Stamp = {epoch: string, rev: number}`
- `TileItem = {id, feedTitle, title, publishedAt, imageHash, summary, read}`; `summary` is `''` when showSummary off; `imageHash` null when showImages off.

Routes (mounted under `/api/m/rss/`):

| Method path | Level | Instance | Body/query | Returns / errors |
|---|---|---|---|---|
| GET `/items` | view | required | - | `ItemsData` = `Stamp & {items: (FeedItem & {read})[] (max 100), feeds: {url,title,error}[]}`; `not_found` if no instance |
| POST `/read` | view | required | `{ids: sha256hex[1..200]}` | `ItemsData` (caller's rev); `not_found` |
| POST `/later` | edit | required | `{id: sha256hex}` | `{ok:true}`; `not_found` (unknown item), `invalid` ("this item has no link") |
| POST `/test` | edit | none | `{url: httpUrl}` | `{ok:true,title,count}` or `{ok:false,title:'',count:0}`; never throws on fetch failure |
| GET `/img/:hash` | view | none | `?thumb=1` | `BinaryResponse` image/webp, `Cache-Control: private, max-age=604800`; `not_found` for bad hash or no blob |

Bus:
- publishes `item.readLater` `{title, url, source (feed title), userId}`; emitted by `POST /later`.
- subscribes: none.

Jobs:
- `fetch`: intervalSec 1800, mode `whenViewed`, per `instance`.

DB (migration id 1, all in `server/index.ts`):
- `m_rss_items` PK `(instance_id,id)`; cols: feed_url, feed_title, title, link, summary, published_at, image_url, image_hash, image_tried (0/1), first_seen. Index `m_rss_items_feed (instance_id, feed_url)`.
- `m_rss_feeds` PK `(instance_id,url)`; error (0/1), checked_at.
- `m_rss_read` PK `(user_id,item_id)`; at. Index `m_rss_read_at (at)`.
- `m_rss_img` PK `hash`; used_at.

Store keys: `rev:<ownerId>` (number, persisted best effort; loaded in setup).
Blobs: `img:<sha256>` (WebP full, max 1600 px), `thumb:<sha256>` (WebP, max 480 px).
Secrets: none. Env vars: none.

Client exports: default `defineClient(...)`; named components via it: `Tile`, `Detail`, `Settings`. `format.ts` exports used by components: `imageSrc(hash, thumb)`, `relativeTime(iso, now, t)`, `safeLink(link)`, `accepts(held, incoming)`.

i18n keys (`t(key, fallback)`), prefix `m.rss.`: setup, notSetUp, empty, unread, loading, markFailed, feedErrors, loadFailed, actionFailed, markRead, original, later, saved, close, feeds, feedUrl, feedTitle, test, remove, addFeed, found, items, notAFeed, count, showImages, showSummary.

Parser output (`ParsedItem` = `FeedItem` + `imageUrl`): `id = sha256(guid || link || title)`; `summary` <=300 chars; `title` <=200 chars; `link` http(s) or null; `publishedAt` ISO or null (year 1990..2200 only).

## Flow

1. Setup: `pusher = createSnapshotPusher(host)`; `epoch = newId(host.now())`; clear `revs`/`lastContent`; load `rev:*` keys; delete item/feed rows of instances not in `host.instances()`.
2. Fetch job (per viewed instance): empty feeds -> `pushFor` (needsSetup) and return.
3. `loadFeed` per feed via `host.http.fetch` (`rule:'publicUrl'`, `ttlSec` 900, `maxBytes` 3 MB, timeout 15 s, Accept header) -> `decodeFeedBytes` -> `parseFeed`. Non-200 or parse error = failed feed.
4. Per feed: success -> `storeFeed` (upsert items, delete items no longer in feed) + `setFeedState(error=false)`; failure -> `setFeedState(error=true)`.
5. `dropOtherFeeds` removes rows of URLs no longer configured.
6. If all feeds failed: throw `DashError('upstream')`; nothing pushed (last snapshot stays).
7. If `showImages`: `fetchImages` (30 newest candidates, max 10 per run) -> `storeRemoteImage` -> set `image_hash`, `image_tried=1` (also set on failure).
8. `housekeeping`: delete read marks with `at` < now-60d; bump `m_rss_img.used_at` for referenced hashes; delete blobs and rows with `used_at` < cutoff.
9. `pushFor(host, instance)`: build snapshot; bump owner rev only if JSON differs from `lastContent`; push `{...stamp, ...content}`.
10. `POST /read`: `INSERT OR IGNORE` read marks for ids that exist in this instance; `bump(owner)` for caller; return `itemsFor`; then `pushFor(..., fresh=true)` for every instance the caller owns.
11. Instance `updated`: `dropOtherFeeds` + `pushFor`. Instance `removed`: `deleteInstanceData`, `pusher.forget`, clear `lastContent`.
12. Client Tile: holds `{epoch,rev,data}`; applies a push only when `accepts()`. Owner click on unread: POST `/read`, apply answer if accepted, then `openDetail({item})` (even on failure, with alert).
13. Client Detail: owner GETs `/items` on mount (non-owners use snapshot only, links null); `later` POSTs `/later` and disables button.

## Invariants / gotchas

- XML parser: `processEntities:false`, `htmlEntities:false`. Entities never expanded by parser (entity bomb inert). Entity decoding happens only in `cleanText` and in `decodeOnce` (img search).
- `cleanText`: up to 4 passes of sanitize-html until stable; then all `<`/`>` replaced by spaces; control and bidi chars removed; whitespace collapsed; cut with `…`. Output must never contain `<` or `>`.
- `safeHttpUrl`: rejects whitespace inside, userinfo (`user:pw@`), non-http(s); resolves against feed URL. Link ordering: Atom `rel` must be empty or `alternate`.
- Image candidate order: enclosure (image/* or image-ish ext), `media:thumbnail`, `media:content` (image medium/type/ext), then first `<img src>` in decoded body/description.
- Image bytes: sniffed by magic (JPEG, PNG, WebP, GIF). SVG and anything else refused. sharp: `failOn:'error'`, `limitInputPixels` 40M, `animated:false`, `.rotate()`. Max 8 MB download.
- Image row is inserted into `m_rss_img` BEFORE blobs are written so an abort cannot orphan blobs.
- A changed `image_url` in an upsert resets `image_hash` and `image_tried`.
- `rev` is per owner (user id), not per instance. Rises only when snapshot content changes (`lastContent`, in-memory: first push after boot always bumps). `/read` always bumps and pushes with `fresh=true` to avoid double bump.
- `epoch` is new each boot; clients accept any push with a different epoch; within an epoch only `rev >= held.rev`.
- `pushFor` reads the stamp after building content so the stamp cannot lag behind the data it accompanies.
- Snapshot content is derived from instance settings at push time: `summary`/`imageHash` blanked when toggles are off. Client also gates on `showImages`/`summary` (second check).
- `/read` only marks ids belonging to the instance named in the header; read state is per user; the tile snapshot carries the instance owner's read state.
- Items absent from the latest successful fetch of a feed are deleted (per feed_url). Failed feed keeps its items.
- Housekeeping runs only after at least one feed succeeded; image blobs are deleted only when unreferenced by any item for 60 days.
- `MAX_LIST` 100 for `/items`; `count` 1..30 for tile; `MAX_ITEMS_PER_FEED` 200 per feed.
- Feed fetch `ttlSec` 900 (cache), image fetch `ttlSec` 3600. Both via `host.http` only; no direct fetch.
- `/test` creates its own `AbortController` (no instance signal).
- Time: all server timestamps via `host.now()`; never `Date.now()` in module logic. Date parsing via `Date.parse` on feed strings only.
- `settings` schema: `feeds` default `[]` even though `.min(1)`; defaults apply before min, so `{}` parses.
- Detail/Tile must not render feed text as HTML; `data-user` attribute marks user-supplied text.
- Image endpoint is `view` level; `/read` is `view` level (own state) - do not raise to edit without reason.
- `item.readLater` publish includes `userId`; no other module subscribes (keep it that way: modules do not import each other).

## Tests

| File | Kind | Covers |
|---|---|---|
| `tests/sanitize.test.ts` | unit | `cleanText` (tags, script/style, escaped markup, cut, control chars), `safeHttpUrl` |
| `tests/parse.test.ts` | unit | `parseFeed` exact items for rss2/atom/rdf; latin1; hostile; external DOCTYPE refused; not-a-feed |
| `tests/server.test.ts` | contract + unit | `runServerContractSuite(server, {moduleDir, happyHttp, viewWrites:['POST /read']})`; fetch job; images (sharp re-encode, SVG refusal, orphan rule, 60-day prune); routes; revs and epochs; `onInstanceChange` removal |
| `tests/client.test.ts` | component | Tile (unread dot, read click, stale push, not owner, thumbnails, setup hint); Detail (list, links, edit control, snapshot fallback); Settings (test button, add/remove rows) |

- Fixtures only; no network. Mock host: `createMockHostWithSetup`, `createMockRouter` from `@dash/module-kit/testing`; `serve(host, table)` helper in `server.test.ts` replaces `host.http.fetch` with a per-URL reply table (string, bytes, Error, or `{status}`).
- Component tests use `@testing-library/svelte`.
- Run: `pnpm --filter @dash/module-rss test`. Typecheck: `pnpm --filter @dash/module-rss typecheck`. Repo-wide: `pnpm check`.

## Extend here

- New instance setting: add zod field with `.default(...)` and `.meta({label})` in `manifest.ts:settings`; read it via `settingsOf`; expose in `client/Settings.svelte` (`current` derived + `onChange`); add `m.rss.*` i18n key; test in `client.test.ts` (Settings) and, if server-visible, `server.test.ts`.
- New route: add `r.get`/`r.post` in `server/index.ts:routes` with `level` (view or edit), `instance`, zod `body`/`query`. For owner-state writes call `bump(host, owner)` then `pushFor(..., true)`. Add test in `server.test.ts` (routes); update the route table in `README.md` and this file.
- New stored item field: `ALTER`-style new migration `{id: 2, up: ...}` in `migrations` (do not edit id 1 once shipped); extend `ItemRow`, `rowsOf`, `itemsFor`/`contentOf` mappers, `ParsedItem`/`mapItem`, `storeFeed` upsert; update `FeedItem`/`TileItem` in `manifest.ts`; then components; then `parse.test.ts` exact-equality expectations.
- New feed format: add branch in `parse.ts:parseFeed` (`doc[...]` detection), new fixture in `fixtures/`, exact-items test in `parse.test.ts`.
- New bus event: add to `manifest.ts:publishes`, call `host.bus.publish`; subscribers must be other modules' manifests (no direct import); test with `server.test.ts` bus assertion pattern (see "later publishes").
- New image rule (size, format): edit `images.ts` constants or `sniffImage`; test in `server.test.ts` images block using sharp-generated bytes.
