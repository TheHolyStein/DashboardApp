# Theme guide

A theme restyles everything: tokens (colours, type, radii), chrome CSS, icons, wording, clock faces, animated
backgrounds, pane transition, chart palette, and optionally full replacements for individual tiles. A theme is a
self-contained folder `themes/<id>/`; it never imports a module. Types are in [contract.md](contract.md) (the theme
types live in `packages/contract/src/theme.ts` and `tokens.ts`).

## Rules that bind every theme

- Import only `@dash/contract`, `@dash/ui` and your own files (test files may also use `@dash/module-kit/theme`).
- Id matches `/^[a-z][a-z0-9-]{1,31}$/`; the folder name equals the id. `theme.ts` default-exports a typed
  `ThemeManifest` object.
- CSS: no `@import`, no `data:` URLs, no cross-origin or absolute `url()`; list extra files in `css` (the first entry
  must end in `tokens.css`). The browser loads nothing third-party (strict CSP): fonts are self-hosted woff2 in the
  theme folder with their licence, `font-display: swap|optional`, at most 300 KB in total.
- Define every token of `REQUIRED_TOKENS` for both modes, scoped as
  `:root[data-theme="<id>"][data-mode="day"|"night"] { ... }` with `#rrggbb` literals for colours.
- Contrast: text 4.5:1 or better in every mode. The suite checks fg/bg, fg/surface (4.5), muted/surface, accent/surface (3);
  `tools/theme-rules.test.ts` is stricter: fg, muted, accent, accent-2, ok, warn, crit on surface, and fg, muted on
  surface-2, all 4.5. Never put a fixed text colour on `background: var(--db-accent...)`; no test checks this inside
  `themes/`.
- Every file with `animation` or `transition` needs a `@media (prefers-reduced-motion: reduce)` block. Scenes stop
  animating under reduced motion (the engine switches intensity to `static`).
- Stills: each background has a WebP/PNG/JPEG still (`staticImage`, optionally `staticImageNight`), at most 150 KB.
  Render them with `node tools/theme-stills.ts <id> [scene]` (needs Playwright Chromium).
- Eager theme chunk (CSS, manifest, icons; not scenes, faces, fonts, overrides) at most 40 KB gzip. Scenes, faces and tile
  overrides are lazy imports.
- Art must be original or properly licensed; icons are safe SVG only (24x24, `currentColor`, no scripts).
- Hook into the UI through the stable attributes `data-part="tile|tile-head|tile-title|pane|pane-title|topbar"` and the
  `--db-*` custom properties, never component class names.

## Anatomy

```
themes/<id>/
  package.json        @dash/theme-<id>
  theme.ts            ThemeManifest: id, name, version, description, css, backgrounds, clockFaces, icons, strings, chart, pane, tiles?
  tokens.css          required tokens, day and night
  base.css            chrome: tile border/clip/surface, headings, focus ring, pane keyframes (add it to `css`)
  icons.ts            svg strings by icon key (missing keys fall back to the default theme)
  strings.ts          wording overrides per locale: { en: { 'module.todo.name': 'Obligations' } }
  background/*.svelte scene components (+ drawing code) and stills
  clock/*.svelte      clock faces (ClockFaceProps)
  tiles/<module>.svelte  optional full tile overrides (same TileProps as the module's tile)
  tests/theme.test.ts runThemeContractSuite(theme, { themeDir })
```

At runtime the engine sets `data-theme`, `data-mode` (`day|night`, from the user's policy: day, night, system, or sun)
and `data-intensity` (`full|calm|static`) on `<html>`. A weak device, battery saver, Save-Data or reduced motion lowers
the intensity; your scene must look good at all three.

## Hello theme: 15 minutes

Prerequisites as for the module guide. Run end to end on a fresh clone.

**1. Scaffold (1 min).**

```sh
pnpm new:theme hello-theme
pnpm install            # links the package; changes pnpm-lock.yaml (plain install, not --frozen-lockfile)
```

The scaffold is a complete minimal theme: tokens for both modes, one `plain` background with a still, a `digital`
clock face, chart palette, pane animation, and a test file.

**2. Run the contract suite (1 min).**

```sh
pnpm --filter @dash/theme-hello-theme test      # 11 pass, 1 skipped
pnpm exec vitest run --project tools tools/theme-rules.test.ts   # cross-theme contrast and voice rules
```

The skipped case is "every tile override renders": it has nothing to check until you add overrides. It covers token
completeness, contrast, still files, faces at 2x1 and 6x4, backgrounds at all intensities, no foreign `url()`,
reduced motion, safe icons and size budgets.

**3. Change the look (4 min).** In `tokens.css` edit the colours of both modes (keep the contrast: use the same
lightness relationships; for example day accent `#0f766e` on white, night accent `#5eead4` on dark). Mirror the accent
in `chart` in `theme.ts`. Edit `name` and `description`. Re-run both test commands; a contrast failure names the pair.

**4. Change the voice (2 min).** In `theme.ts` set `strings: { en: { 'module.clock.name': 'Hello hour' } }` (or move them
to a `strings.ts`). Keys must exist in the shell or module sources as `t('key', 'fallback')` or be
`module.<id>.name` of an existing module, and `{placeholders}` must match the fallback. Re-run the tests.

**5. Add chrome (2 min).** Create `base.css` with rules on `[data-part="tile"]`, `[data-part="tile-title"]` and the
focus ring, add `'base.css'` to `css` after `'tokens.css'`, and keep any animation inside a reduced-motion guard.

**6. Lint, registry, see it (4 min).**

```sh
pnpm exec eslint themes/hello-theme
pnpm gen                # adds the theme to the web registry (also runs before dev, lint, test, build)
pnpm dev                # then sign in, Settings > Appearance, pick "Hello Theme"
```

Check day and night, phone width, each intensity, and reduced motion. Before pushing: `pnpm check`; for the visual
pass `pnpm e2e` (all themes, all tiles, day and night; the theme list is hard-coded in `e2e/themes.spec.ts`).
To remove the experiment delete `themes/hello-theme`, then `pnpm install` and `pnpm gen`.

## Going further

- **More backgrounds:** a Svelte component taking `BackgroundProps` (`mode`, `intensity`, `env`). One `<canvas>`, device pixel
  ratio capped at 1.5, randomness seeded from the scene id, react to `env` smoothly (its fields can be null), 30 fps
  cap. Use `@dash/ui/scene` and `/scene-kit`. Register in `backgrounds` with stills, then run `tools/theme-stills.ts`.
- **Clock faces:** `ClockFaceProps` (`now`, `mode`, `size`, `showSeconds`, `hour12`, `timeZone`, `label?`). The hour and
  minute must be readable text or in an `aria-label` on a `role="img"` element.
- **Tile overrides:** `tiles/<module>.svelte` registered under `tiles`. It receives the module tile's props and must render
  `data === undefined` and stale states, work at the module's min and max size, and keep every `data-edit` control. The shell
  opens the detail on body click. The module needs a `fixtures/tile.json` so the suite can render it. Export `minSize` when the
  override cannot fit smaller.
- **Voice rules:** never change meaning ("Calendar" may become "Chronicle"; "Delete" stays understandable).
- Reference themes: `themes/space`, `themes/gloomy`, `themes/medieval` (each has a README); screenshots in `docs/themes/`.
- Engine behaviour and the full interface: `docs/agents/themes.md`.
