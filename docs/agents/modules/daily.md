# daily (modules/daily)

Quote, photo or artwork of the day. One item per UTC-stored date and kind, shared by all instances of that kind. Scope `shared`, `multiInstance: true`, levels `['view']` only.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | `defineManifest` (id, tile sizes, settings, jobs, outbound hosts); exports `KINDS`, `settings`, `Snapshot` types |
| `server/index.ts` | `defineServer`: migration, `pick` job, `onInstanceChange`, routes `/img/:hash` and `/history`, store helpers, blob sweep |
| `server/images.ts` | Magic-byte check, sharp re-encode to WebP, `ingestImage` (fetch via `host.http`, store full + thumb blobs) |
| `server/text.ts` | `plainText(input, max)`: strips tags/entities/control chars from remote text |
| `server/sources/types.ts` | `DailySource` interface, `NEVER_ABORTED`, `dayNumber(date)` |
| `server/sources/quote.ts` | ZenQuotes source, `bundledQuote`, `dayOfYear` |
| `server/sources/photo.ts` | Wikimedia featured-feed (picture of the day) source |
| `server/sources/art.ts` | Art Institute of Chicago public-domain source (date-indexed) |
| `server/quotes.json` | 300 bundled public-domain quotes `{text, author, source}` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | Quote typeset, or image with optional caption; not interactive |
| `client/Detail.svelte` | Full image/quote, credit, source link, last 30 items (view-only) |
| `env.d.ts` | `*.svelte` module declaration |
| `package.json`, `tsconfig.json`, `vitest.config.ts`, `README.md` | Package manifest, TS config, `moduleVitestConfig()`, module readme |
| `tests/` | Vitest: client contract, server contract, images, sources, shared helpers (see Tests) |
| `fixtures/` | `art.json`, `photo.json`, `quote.json` (ZenQuotes shape), `detail.json`, `tile.json` |

## Interfaces

**Settings** (`settings`): `kind` enum `quote|photo|art` default `quote` (label Show); `fit` `cover|contain` default `cover` (label "Image fit"); `showCaption` bool default `true`. Config: `{}`. Secrets: none. Publishes/subscribes: none.

**Snapshots** (`manifest.ts`):
- `QuoteSnapshot` `{ kind:'quote', text, author, date }`
- `ImageSnapshot` `{ kind:'photo'|'art', title, credit, sourceUrl, imageHash, thumbHash, date }`
- `date` = `YYYY-MM-DD` in the owner's zone.

**HTTP routes** (`server/index.ts`, both `level: 'view'`):
- `GET /img/:hash` → `BinaryResponse` image/webp, `Cache-Control: private, max-age=604800`. Non-`/^[0-9a-f]{64}$/` or missing blob → `not_found` (404).
- `GET /history` (query `kind`; zod query `{kind: enum KINDS}`; bad kind → 422) → `Snapshot[]`, newest first, max 30 per kind.
- Client-facing URL prefix: `/api/m/daily/...`.

**Jobs**: `pick`, `intervalSec: 3600`, `mode: 'always'`, `per: 'instance'`. No-op if `instance` undefined.

**Hooks**: `setup(host)` creates `createSnapshotPusher(host)`. `onInstanceChange(kind, instance, host)`: `'removed'` → `pusher.forget(id)`; otherwise pushes stored snapshot for today's date (no fetch) if one exists.

**DB** (migration id 1):
- `m_daily_items(id TEXT PK, kind, date, payload JSON, created_at, UNIQUE(kind,date))`
- `m_daily_blobs(hash TEXT PK, unref_since TEXT NULL)`

**Blob store**: keys `img:<sha256 hex>`, content type `image/webp`.

**Outbound hosts** (manifest `outbound`): `zenquotes.io`, `commons.wikimedia.org`, `upload.wikimedia.org`, `api.wikimedia.org`, `api.artic.edu`, `www.artic.edu`.

**Host services used**: `host.now()`, `host.users()` (for `timeZone`, `role`), `host.http.fetch(url, {ttlSec|method,headers,body|as:'buffer',maxBytes,timeoutMs})`, `host.store.db` (`get/all/run/transaction`), `host.store.blob` (`put/get/delete`), `host.log.warn`.

**Errors**: `DashError('not_found')`, `DashError('upstream', msg)` for all upstream/image failures.

**Client components**: `Tile` (props `data, size, settings, stale, t`), `Detail` (props `data, api, t, locale, close`). Detail calls `api.get('/history', {kind})`.

**i18n keys**: `m.daily.detail` (Daily), `m.daily.loading` (Loading), `m.daily.source` (View source), `m.daily.history` (Recent), `m.daily.historyFailed`, `m.daily.close` (Close).

**Tile sizes**: default `w4 h3`, min `w2 h2`, max `w12 h8`.

## Flow

1. `pick` job per instance: `settingsOf(instance)` → `localDate(host, ownerId, signal)` → `stored(kind, date)`.
2. If none stored: `sources[kind].pick(host, date, signal)` → `save(host, snap)` (INSERT OR IGNORE, then prune rows of that kind to newest 30 by date, in a transaction).
3. `pusher.push(instance.id, snap)`, then `sweepBlobs(host)`.
4. Quote: `GET zenquotes.io/api/today` (ttl 600) → `plainText` → on error (incl. author matching `/zenquotes/i`) log warn → `bundledQuote(date)` = `bundled[dayOfYear(date) % 300]`.
5. Photo: `GET api.wikimedia.org/feed/v1/wikipedia/en/featured/YYYY/MM/DD` (ttl 3600) → candidates `image.source` then `thumbnail.source` (only https on `upload.wikimedia.org`) → first successful `ingestImage` wins → title/credit/sourceUrl via `plainText`.
6. Art: POST `api.artic.edu/api/v1/artworks/search` with `from=0,limit=1` for `pagination.total` → `window = min(total, 9999)` → `index = dayNumber(date) % window` → search `from=index,limit=1` → Hit zod parse → `ingestImage` of IIIF `https://www.artic.edu/iiif/2/<image_id>/full/1686,/0/default.jpg`.
7. `ingestImage`: `host.http.fetch(url, {as:'buffer', maxBytes 8e6, timeoutMs 20000})` → status must be 200 → `toWebp(raw, 1600)` → `toWebp(full, 480)` → sha256 each → for each blob: `INSERT OR IGNORE INTO m_daily_blobs (hash, unref_since NULL)` then `blob.put`.
8. `sweepBlobs`: live set = hashes referenced by all items; unreferenced blobs get `unref_since = now`; after `BLOB_GRACE_MS` (60 d) deleted from blob store and table; referenced ones have `unref_since` cleared.
9. Tile render: `size.w>=4 && size.h>=3` → full `imageHash`, else `thumbHash`; src `/api/m/daily/img/<hash>`.
10. Detail open: fetch `/history` (query `kind`) (failure → local alert), full image from `imageHash`, source link only if `https://`.

## Invariants / gotchas

- Item date uses the owner's zone (`Intl.DateTimeFormat('en-CA', {timeZone})`); unknown owner → first `role==='admin'` user's zone → `UTC`. Server runs UTC. Never `Date.now()`; use `host.now()`.
- Detail formats dates with `timeZone: 'UTC'` on purpose (calendar days, not instants).
- `m_daily_items` is shared per kind across instances; `INSERT OR IGNORE` + UNIQUE(kind,date) makes concurrent picks idempotent.
- A stored item for (kind, date) short-circuits all network calls; `pick` returns early when `instance` is undefined.
- Image failure in `pick` rejects the job and stores nothing (no snapshot pushed). Quote is the only source that falls back silently.
- `ingestImage` must insert the blob row before `blob.put` so a crash never leaves an untracked blob.
- Magic bytes only: JPEG, PNG, GIF (87a/89a), WebP accepted; SVG/HTML refused. Output always re-encoded WebP (metadata dropped), never enlarged past source.
- Limits: `MAX_BYTES` 8,000,000 input; `MAX_PIXELS` 40,000,000 (sharp `limitInputPixels`, `failOn:'error'`); full 1600 px, thumb 480 px, quality 82.
- Photo: only `https://upload.wikimedia.org` image URLs and `https://commons.wikimedia.org` source links; else sourceUrl is built as `commons.wikimedia.org/wiki/<title with _>`.
- Remote text always through `plainText`; titles ≤160, credits ≤200/240, quote ≤600, author ≤120 chars (ellipsis at max).
- Art `from` must stay ≤ 9999 (Elasticsearch 10 000 window cap).
- History cap `HISTORY_LIMIT = 30` per kind; `save` prunes after insert.
- `BLOB_GRACE_MS` exported; tests advance `host.advance()` against it.
- Detail's history failure is handled locally (a rejected promise is not caught by a boundary).
- `fit` and `showCaption` affect only `Tile`; `Detail` ignores them.
- `README.md` says quotes need a human skim (authors written without source access).

## Tests

- Run: `pnpm --filter @dash/module-daily test` (vitest run). Typecheck: `pnpm --filter @dash/module-daily typecheck`.
- `tests/client.test.ts`: `runClientContractSuite(client, {moduleDir, tileFixture:'tile', detailFixture:'detail'})`.
- `tests/server.test.ts`: `runServerContractSuite(server, {moduleDir, happyHttp: respondOk})`.
- `tests/images.test.ts`: pixel limit, hostile payloads (SVG/HTML), magic bytes, webp re-encode dims, EXIF stripped, 60-day blob sweep, `/img/:hash` route headers and 404s.
- `tests/sources.test.ts`: quote/photo/art fixture mapping, deterministic art index, host whitelist, credit HTML stripping, `plainText`, job idempotence per date, owner-zone date, 30-item history, failed image stores nothing.
- `tests/helpers.ts`: `NOW = 2026-11-28T08:00:00Z`; `instance(id, over)`; `setup({instances, now})` → `{host, job}`; `makeImage(format,w,h)` (sharp-generated, no fixtures); `respondImages(host)` (upload.wikimedia.org and www.artic.edu/iiif); `respondOk(host)`.
- Mock host: `createMockHostWithSetup`, `createMockHost`, `applyMigrations`, `createMockRouter`, `loadFixture(dir, name)`, `host.respond(pattern, {status,data,headers})`, `host.requests`, `host.pushed`, `host.setUsers`, `host.setInstances`, `host.advance(ms)`.
- No live network: all upstream via `host.respond`.

## Extend here

- **New source kind**: add a `DailySource` in `server/sources/<kind>.ts` returning a `Snapshot` with `kind`/`date`; add the literal to `KINDS` and to `ImageSnapshot`/`QuoteSnapshot` unions in `manifest.ts` if shape differs; register in `sources` map in `server/index.ts`; add `outbound` host(s) in `manifest.ts`; add `tests/sources.test.ts` case with a `fixtures/<name>.json`; update `Tile.svelte`/`Detail.svelte` branches (`data.kind === ...`); run module tests.
- **New remote image host**: whitelist in the source (like `httpsOn`), add to `outbound`, route the URL through `ingestImage`; add a respond line to `tests/helpers.ts` `respondImages`.
- **New setting**: add zod field with `.default()` and `.meta({label})` in `manifest.ts` `settings`; read it in `Tile.svelte` via `settings?.<field>`; add default assertions to tests if behaviour depends on it.
- **Change image sizes/quality**: constants in `server/images.ts` (`FULL_WIDTH`, `THUMB_WIDTH`, quality in `toWebp`); update `tests/images.test.ts` expected widths.
- **Change history length**: `HISTORY_LIMIT` in `server/index.ts`; update `tests/sources.test.ts` expectation of 30.
- **Add bundled quotes**: edit `server/quotes.json` (keep `text`, `author`, `source`, unique text); `tests/sources.test.ts` asserts exactly 300 distinct entries, so update that count too.
