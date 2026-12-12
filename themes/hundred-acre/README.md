# Hundred Acre Wood

A storybook from the 1920s: cream paper, scratchy pen-and-ink lines and pale watercolour washes (honey, sage, faded sky blue) by day; a lantern in the wood, inky blue-green and parchment text by night. Tiles are paper cards whose edges were inked by hand; headings are hand-lettered.

- **Scenes:** `wood` (ink trees with sage foliage and a wandering path; by night a lantern-lit window in a trunk and fireflies), `map` (an invented storybook map with a dotted path, a bridge, a sandy pit, thistles and a honey tree), `balloon` (a wide sky, one blue balloon, bees, the top of a tree with honey pots; by night the moon and stars). Each is a draw function in `background/<id>.ts` built from the pen and wash helpers in `background/ink.ts`; the still images are rendered from it with `node tools/theme-stills.ts hundred-acre`.
- **Clock faces:** `honeypot` (default; an ink-drawn pot whose paper label carries the time), `storybook` (analogue, hand-lettered numerals, pencil hands).
- **Tile overrides:** `clock`, `weather` (ink drawings of sun, cloud, rain, snow, storm, fog and wind, told in a gentle sentence). Weather uses the module's own tile below 2x2.
- **Voice:** `strings.ts` (en, de).
- **Icons:** `icons.ts`, ink lines with round ends; icons not drawn here fall back to the default theme.

All artwork is drawn in code for this project.

| Font | Use | Licence |
|---|---|---|
| Patrick Hand 400 | headings, display, numerals | OFL 1.1, `fonts/LICENSE-patrick-hand.txt` |
| Libre Caslon Text 400, 400 italic, 700 | body | OFL 1.1, `fonts/LICENSE-libre-caslon-text.txt` |
