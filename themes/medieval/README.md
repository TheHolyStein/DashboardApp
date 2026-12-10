# Medieval

An illuminated manuscript by day, a candle-lit hall at night: parchment surfaces, double-ruled borders with small corner flourishes, blackletter headings over a readable old-style face, burgundy and gold.

- **Scenes:** `map`, `hall`, `glass`, `desk`. Each is a draw function in `background/<id>.ts`; the still images are rendered from it with `node tools/theme-stills.ts medieval`.
- **Clock faces:** `roman` (default), `sundial` (a candle at night), `tower`.
- **Tile overrides:** `clock`, `weather` (coat of arms; the module's own tile below 2x2), `todo` (grouped by list, all controls kept), `calendar`, `moon`.
- **Voice:** `strings.ts`. Numbers in data stay arabic; roman numerals appear in clock faces only.
- **Blackletter** is set in `base.css` at 17 px and more, never through a token, because modules use the heading token for small labels too. A test guards this.

All artwork is drawn in code for this project.

| Font | Use | Licence |
|---|---|---|
| Cormorant Garamond 600 | figures 0-9 only | OFL 1.1, see `fonts/` |
| UnifrakturCook 700 | tile, pane and page headings | OFL 1.1, see `fonts/` |
| IM Fell English 400 | body, display | OFL 1.1, see `fonts/` |
| IM Fell English SC 400 | labels, small headings | OFL 1.1, see `fonts/` |
