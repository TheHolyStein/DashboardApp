# News feeds (`rss`)

Headlines from RSS 2.0, Atom 1.0 and RSS 1.0 feeds you choose, with a reader view.

- Scope `user`, multi-instance. Instance settings: `feeds` (1 to 10 `{url, title}`, http(s) only), `count` (1 to 30, default 8), `showImages` (default off), `showSummary` (default on).
- Job `fetch` (every 30 min while viewed): feeds are fetched through `host.http` with the `publicUrl` rule (`ttlSec` 900, `maxBytes` 3 MB), at most 200 entries per feed are read, merged by date. A failing feed keeps its previous items and is flagged in the detail view; if every feed fails the last snapshot stays.
- Untrusted content: the XML parser never expands entities (no DOCTYPE bomb, no external entities). Every title and summary is reduced to plain text server-side (`server/sanitize.ts`, at most 300 characters for a summary); only `http(s)` links survive, resolved against the feed URL. No HTML reaches the client.
- Images (only with `showImages`): fetched with `host.http` (8 MB max), checked by magic bytes (JPEG, PNG, WebP, GIF; SVG refused), re-encoded with sharp to WebP (1600 px, thumbnail 480 px), stored as blobs `img:<sha256>` / `thumb:<sha256>` and served from `GET /img/:hash` (`?thumb=1`). The browser never gets a remote URL. Blobs and read marks not referenced for 60 days are deleted by the `fetch` job.
- Routes: `GET /items` (view, instance), `POST /read` (view, own state), `POST /later` (edit; publishes `item.readLater`), `POST /test` (edit; settings form), `GET /img/:hash` (view).
- Read state is per user (`m_rss_read`). The tile snapshot carries the instance owner's state.
- Tests use only `fixtures/` (rss2, atom, rdf, hostile, latin1). Run `pnpm --filter @dash/module-rss test`.
