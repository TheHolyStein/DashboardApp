# Contract change 004: v4, themes

`CONTRACT_VERSION` 3 to 4. Additive only; existing themes and modules need no change.

- `ThemeManifest.backgrounds[].staticImageNight?`: a second still image. `static` intensity showed the same picture by day and by night. Without it both modes keep sharing `staticImage`.
- `BackgroundProps.page?`: id of the page on screen, so a scene can react to a page change.

Shell and shared components, for theme stylesheets:

- `Tile` and `Pane` (`@dash/ui`) now apply `--db-shadow`, `--db-tile-clip`, `--db-font-heading`, `--db-heading-case` and `--db-heading-track`, which every theme had to define but nothing used.
- Stable hooks: `data-part="tile" | "tile-head" | "tile-title" | "pane" | "pane-title" | "topbar"`. Do not select the components' class names.
- `ThemeManifest.pane` takes effect: the engine sets `--pane-in`, `--pane-out` and `--pane-ms` on the root element. The pane waits for the closing animation unless reduced motion is on.
- `data-intensity="full" | "calm" | "static"` on the root element.
- `@dash/ui/scene`: the canvas runner and drawing helpers for background scenes (30 fps cap, pixel ratio cap, seeded randomness, eased surroundings).

Theme contract suite: new case `fonts, images and the theme chunk stay within budget`; a tile override is now checked with the module's whole client contract (undefined data, stale, min and max size, `t()`, no edit controls for viewers).
