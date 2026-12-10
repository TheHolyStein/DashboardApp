# Daily (`daily`)

A quote, photo or artwork of the day, one item per UTC date and kind, shared by all instances of that kind.

- Quote: ZenQuotes `/api/today`; on any failure (or its rate-limit notice) a bundled public-domain quote (`server/quotes.json`, 300) chosen by day of year.
- Photo: Wikimedia featured feed for the date (picture of the day).
- Art: Art Institute of Chicago, public-domain artworks with an image; index derived from the date; IIIF image at 1686 px.
- Images never reach the browser as remote URLs: fetched via `host.http`, magic bytes checked (JPEG/PNG/WebP/GIF; SVG refused), re-encoded with sharp to WebP (1600 px, thumbnail 480 px), stored as blobs and served from `GET /img/:hash`. Blobs unreferenced for 60 days are deleted by the `pick` job.
- Credits and titles are reduced to plain text server-side. History: last 30 items per kind (`GET /history?kind=`).
- Instance settings: `kind`, `fit`, `showCaption`. Run `pnpm --filter @dash/module-daily test`.

Bundled quotes (`server/quotes.json`, 300) are public-domain authors with a named work in `source` (Shakespeare, King James Bible, Walden, Poor Richard, Meditations, ...). They were audited conservatively but written without access to the originals: the list should still get a human skim.
