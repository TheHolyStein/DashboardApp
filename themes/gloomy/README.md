# Gloomy

Quiet, overcast, slightly gothic: charcoal and fog, a thin serif, one desaturated red. Nothing glows and almost nothing moves. Day mode is an overcast noon, not a bright theme.

- **Scenes:** `moor`, `forest`, `window`, `city`. Each is a draw function in `background/<id>.ts`; the still images are rendered from it with `node tools/theme-stills.ts gloomy`.
- **Clock faces:** `mourning` (default), `pendulum`, `almanac`.
- **Tile overrides:** `clock`, `weather` (barometer; the module's own tile below 2x2), `daily` (quotes as epitaphs, pictures unchanged), `countdowns` (tally marks up to 30 days).
- **Voice:** `strings.ts`.

All artwork is drawn in code for this project.

| Font | Use | Licence |
|---|---|---|
| Cormorant Garamond 400, 600 | headings, body, display | OFL 1.1, `fonts/LICENSE-cormorant-garamond.txt` |
| IBM Plex Mono 400 | mono | OFL 1.1, `fonts/LICENSE-ibm-plex-mono.txt` |
