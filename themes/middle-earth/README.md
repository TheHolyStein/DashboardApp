# Middle-earth

Old map and storybook: a thin ink frame with a fine inner rule and a small knot at each corner, wide-tracked uncial headings and an old-style body serif. Day is aged map vellum with red-and-black ink; night is starlight, silver on blue-black with a golden glow.

- **Scenes:** `shire` (round doors in a green hill, a winding lane, a party tree; lit windows and fireflies at night), `mountains` (pen-hatched misty peaks, a river, a lone tower; snow under stars and moon at night), `map` (an invented chart on vellum with hatched ranges, forests, a river, a compass rose and a dashed journey in red; silver and gold ink at night). Each is a draw function in `background/<id>.ts`; the stills are rendered from it with `node tools/theme-stills.ts middle-earth`.
- **Clock faces:** `ring` (default; a golden ring with abstract flowing marks that glow faintly at night), `compass` (a map compass rose with hands).
- **Tile overrides:** `clock`, `weather` (an ink-drawn sky and a traveller's report; the module's own tile below 2x2).
- **Voice:** `strings.ts` (English and German).

All artwork is drawn in code for this project. The marks round the clock ring are abstract ornament, not writing in any script.

| Font | Use | Licence |
|---|---|---|
| Uncial Antiqua 400 | headings, display | OFL 1.1, `fonts/LICENSE-uncial-antiqua.txt` |
| EB Garamond 400, 600 | body | OFL 1.1, `fonts/LICENSE-eb-garamond.txt` |
