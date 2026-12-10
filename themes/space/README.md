# Space

Ship console in deep space: cut-corner tiles with thin cyan outlines that glow at night, ice-white station daylight by day. Headings are uppercase with wide tracking.

- **Scenes:** `starfield`, `nebula`, `planet`, `station`. Each is a draw function in `background/<id>.ts`; the still images are rendered from it with `node tools/theme-stills.ts space`.
- **Clock faces:** `segment` (default), `orbit`, `stardate`.
- **Tile overrides:** `clock`, `weather`, `network`, `moon`. Weather and network use the module's own tile below 2x2.
- **Voice:** `strings.ts`.

All artwork is drawn in code for this project.

| Font | Use | Licence |
|---|---|---|
| Orbitron 400, 700 | headings, display | OFL 1.1, `fonts/LICENSE-orbitron.txt` |
| Share Tech Mono 400 | body, mono | OFL 1.1, `fonts/LICENSE-share-tech-mono.txt` |
