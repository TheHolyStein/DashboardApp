# Themes (theme engine + theme folders)

Theme engine (`apps/web/src/theme`) loads one theme manifest + CSS at a time, resolves day/night mode, background intensity, string overrides, tile/clock/icon/chart seams. Themes (`themes/<id>`) are self-contained folders: `default`, `gloomy`, `medieval`, `space`, `hundred-acre`, `middle-earth`. Contract: `packages/contract/src/theme.ts` (`ThemeManifest`, `validateTheme`, `ThemeSeam`), `tokens.ts` (`REQUIRED_TOKENS`, `CONTRAST_PAIRS`). `CONTRACT_VERSION` = 5 (themes changed in v4: `docs/contract-changes/004-themes.md`).

## Files
Engine (`apps/web/src/theme/`):

| path | role |
|---|---|
| engine.svelte.ts | `createThemeEngine(deps)`, singleton `theme`, `setThemeNotifier` |
| ThemeRoot.svelte | sets seam contexts; syncs session prefs to engine |
| BackgroundHost.svelte | renders scene or static image; `localDayIndex`, `resetFailedScenes` |
| css-loader.ts | `import.meta.glob` of themes css/assets; `loadThemeStylesheet`, `themeAssetUrl` |
| mode.ts | `resolveMode`, 07:00/19:00 fallback, `msToNextBoundary` |
| intensity.ts | `decideIntensity`, `createIntensityGovernor`, `setUserIntensityOverride` |
| env.svelte.ts | `createSceneEnv`, singleton `sceneEnv`, `approximateSunAltitude` |

Theme folder `themes/<id>/` (all share this layout):

| path | role |
|---|---|
| theme.ts | default-export `ThemeManifest` (typed object, no kit import) |
| tokens.css | `--db-*` tokens per mode; must be `css[0]` |
| base.css | chrome styling, `data-part` hooks, pane keyframes, reduced-motion |
| icons.ts | `icons` record of svg strings (24x24, `currentColor`) |
| strings.ts | string overrides (all but default, which inlines `{en:{},de:{}}`) |
| background/*.svelte (+ `<id>.ts`, `<id>-day/night.webp`) | scene component, draw fn, stills |
| clock/*.svelte | clock faces |
| tiles/*.svelte | full tile overrides for modules (not default) |
| fonts/ | woff2 + LICENSE files (not default; system fonts) |
| tests/theme.test.ts | runs `runThemeContractSuite` |
| package.json, tsconfig.json, vitest.config.ts, env.d.ts | pkg `@dash/theme-<id>`, `moduleVitestConfig` |
| README.md | all but default: scenes, faces, overrides, font licences |

Other: `apps/web/test/theme/` (unit tests + `fixtures/`), `tools/new-theme.ts` + `tools/templates/theme/`, `tools/theme-stills.ts`, `tools/theme-rules.test.ts`, `packages/module-kit/src/suite-theme.ts`, `docs/themes/<id>/*.jpg` (screenshots only; no text docs), `apps/web/src/generated/themes.ts` (generated registry).

Theme contents: default: backgrounds plain/gradient, faces digital/analog, no tile overrides, pane `db-pane-in/out` 250ms. gloomy: moor/forest/window/city; mourning/pendulum/almanac; tiles clock, weather, daily, countdowns; 320ms. medieval: map/hall/glass/desk; roman/sundial/tower; tiles clock, weather, todo, calendar, moon; 300ms. space: starfield/nebula/planet/station; segment/orbit/stardate; tiles clock, weather, network, moon; 220ms; night chart `glow: true`. hundred-acre (storybook pen-and-ink + watercolour, original art in the 1920s book style): wood/map/balloon; honeypot/storybook; tiles clock, weather; 280ms. middle-earth (map vellum by day, starlight by night): shire/mountains/map; ring/compass; tiles clock, weather; 320ms.

## Interfaces
`ThemeManifest` fields: `id` (ID_RE `/^[a-z][a-z0-9-]{1,31}$/`), `name`, `version` (semver), `description`, `css[]` (rel paths, `css[0]` ends `tokens.css`), `backgrounds[]` (>=1: `id,name,component: ()=>import(),staticImage,staticImageNight?`), `clockFaces[]` (>=1), `icons` (`IconKey|string` -> svg), `strings[locale][key]`, `chart: Record<Mode, ChartPalette>` (`series` >=6, `grid,axis,fill 0..1,lineWidth,glow`), `pane: {durationMs<=400,in,out}` (CSS animation names), `tiles?: Record<ModuleId, lazy>` (module may export `minSize`).

`validateTheme(m): string[]` checks: id, semver, css[0], bg>=1 + staticImage + unique ids, faces>=1 unique, chart series>=6 both modes, pane<=400ms.

`ICON_KEYS` (32): settings close edit add remove drag resize bell user day night warn ok stale clock calendar todo weather network nas server rss moon stocks art github wled link note habit timer launch.

Props: `BackgroundProps {mode,intensity,env: SceneEnv,page?}`; `SceneEnv {sunAltitudeDeg,weather,moonPhase,now}`; `ClockFaceProps {now,mode,size,showSeconds,hour12,timeZone,label?}`.

Engine API (`theme`): getters `current,id,mode,intensity,policy`; `set(id): Promise<void>`, `setPolicy(ModePolicy)`, `setIntensity`, `tileFor(moduleId,size?)`, `clockFace(id?)`, `icon(name)` (theme then default, `''` if none), `chart()`, `t`, `dispose()`. `ModePolicy = 'day'|'night'|'system'|'sun'`.

`ThemeSeam` (context `THEME_CONTEXT_KEY`): `tileFor,id,clockFace,chart,mode,icon`; also `ICONS_CONTEXT_KEY` (icon fn), `T_CONTEXT_KEY` (`theme.t`).

DOM contract set by engine on `<html>`: `data-theme=<id>`, `data-mode=day|night`, `data-intensity=full|calm|static`, style props `--pane-in`, `--pane-out`, `--pane-ms`, `<meta name=theme-color>` = `--db-bg`. Stable CSS hooks from `@dash/ui`: `data-part="tile|tile-head|tile-title|pane|pane-title|topbar"` (never select component class names). Tile/Pane apply `--db-shadow --db-tile-clip --db-font-heading --db-heading-case --db-heading-track`.

REQUIRED_TOKENS (both modes): `--db-bg fg muted accent accent-2 surface surface-2 border-color border radius shadow font-body font-heading font-mono font-display ok warn crit focus tile-pad gap tile-clip heading-case heading-track`.

Token scope selector: `:root[data-theme="<id>"][data-mode="day"|"night"] { ... }`. `base.css` scopes the same way (`color-scheme: light|dark`).

Inputs: session `me.prefs.theme` (default `'default'`), `prefs.modePolicy`, `prefs.timeZone`, `prefs.locale`; stream snapshot `core:sun` (`isDay`, sunrise/sunset); background id from `PageDto.background` (scene id, `'rotate'`, or null).

## Flow
1. `ThemeRoot` effect: when session not `loading`, `theme.set(prefs.theme ?? 'default')` + `setPolicy(prefs.modePolicy)`.
2. `set`: dedupe by pending id/current id; `run` loads manifest from generated registry, `validateTheme`, then loads each `css[]` via `loadThemeStylesheet` (`<link data-theme-css>`, 10s timeout).
3. Failure of non-default: `notify(theme.loadFailed)`, load `default`. Default failure: notify `theme.defaultFailed`, run unstyled. Stale `seq` results are discarded and their links removed.
4. `activate`: swap `current`, set `data-theme`, pane props, remove old links, sync `theme-color`.
5. Mode: `resolveMode(policy,{systemDark,sun,now,timeZone})`; effect writes `data-mode`. Policy `sun` uses `core:sun.isDay`, else 07:00-19:00 in user TZ with a timeout (`msToNextBoundary`) re-evaluation; no polling.
6. Strings: `t(key,fallback,vars)` = theme `strings[locale][key]` (`Object.hasOwn`) -> app locale string (`lookupLocale`) -> fallback, then `interpolate`. `setStringOverlay` also feeds the global `t` for modules.
7. Background: `BackgroundHost` picks scene (id, `rotate` = `localDayIndex % length`, else first). Static image always resolved (night uses `staticImageNight ?? staticImage`). Scene component imported only if intensity != `static`, doc visible, not in `failedScenes`; wrapped in `svelte:boundary`, error -> still image, logged once.
8. Intensity governor (started by host): `decideIntensity`: user override wins; reduced-motion or Save-Data -> `static`; battery <20% not charging -> `calm`; else `full`. Avg fps <30 over 3s window (after 500ms settle; gaps >1s discard) lowers one level for the session (`sessionCap`, never climbs back). Sampling only with active scene, visible, no override. `apply` -> `theme.setIntensity`.
9. Tile override: `tileFor` loads `manifest.tiles[moduleId]` (cached per manifest); returns null if load fails or size < module's `minSize`.
10. Clock face: id match -> first own face -> default theme's first face.

## Invariants / gotchas
- Themes import only `@dash/contract`, `@dash/ui`, own files (lint: `eslint.config.js`). Theme tests may import `@dash/module-kit/theme`; runtime theme files may not.
- Allowed CSS: no `@import`, no `data:` URLs, no cross-origin or absolute `url()`; list files in `css` instead. Fonts: woff2 only, in theme folder, `font-display: swap|optional`. No third-party loads (strict CSP).
- Every `animation`/`transition` css file needs `@media (prefers-reduced-motion: reduce)`. Default theme forces `animation-duration: 1ms !important`. Pane waits for closing animation unless reduced motion.
- Contrast pairs (suite, `CONTRAST_PAIRS`): fg/bg 4.5, fg/surface 4.5, muted/surface 3, accent/surface 3. Stricter `tools/theme-rules.test.ts`: fg, muted, accent, accent-2, ok, warn, crit on surface and fg, muted on surface-2 all >=4.5 (needs `#rrggbb` literals in token blocks, per mode).
- No fixed text colour (`#`, `white`, `var(--db-on-accent)`) on `background: var(--db-accent...)`. `tools/theme-rules.test.ts` scans only `apps/web/src`, `packages/ui/src` and `modules`, so check theme CSS and tile overrides by hand.
- Strings: keys must exist in shell/module `t('key','fallback')` source or be `module.<id>.name` for an existing module; `{placeholder}` sets must match the fallback exactly.
- Stills: `staticImage` files must exist, be WebP/AVIF/PNG/JPEG, non-empty, <=150 KB. Fonts total <=300 KB. Eager theme chunk (root `.css`/`.ts` gzip) <=40 KB.
- Icons: safe svg only (whitelisted elements; paint attributes; no scripts). Use `currentColor`. Theme icon wins over module icons for same name; unknown names fall back to default theme.
- Pane `durationMs` <=400. Keyframe names in `pane.in/out` must exist in theme css.
- Scene/clock components must stop animating at `static` and leave no pending timers/rAF after unmount (suite probes). Clock faces must expose time as text or `role="img"` with aria-label containing it.
- Time: scenes receive `now` via `env`/props, no `Date.now()`; env ticks per minute, stops while hidden.
- Only `'default'` is loaded as fallback (`DEFAULT_ID`); do not delete or break it. Keep ids = folder names; registry generated by `pnpm gen` (`apps/web/src/generated/themes.ts`).
- `docs/themes/**` holds screenshots only. Ownership of theme and engine paths: root `CLAUDE.md` (`apps/web/src/theme/**`, `themes/default/**`).

## Tests
- Engine: `apps/web/test/theme/{engine,mode,intensity,env,background,css-pipeline,i18n,theme-root}.test.ts` with `fixtures/` (`harness.svelte.ts` fake deps, `Scene_a/b/c`, `SceneThrows`, `RootWithConsumer`, `SeamConsumer`). Run `pnpm --filter @dash/web test` (or `pnpm test`).
- Per theme: `themes/<id>/tests/theme.test.ts` = `runThemeContractSuite(theme, { themeDir })` (`// @vitest-environment jsdom`). Run `pnpm --filter @dash/theme-<id> test`. Cases: manifest valid; tokens define REQUIRED_TOKENS day+night; contrast pairs; static image files; clock faces render at 2x1 and 6x4 and expose time; backgrounds render in full/calm/static, no animation at static, no leaks; tile overrides pass module client contract with `fixtures/tile.json`; css no @import/foreign url; fonts exist/woff2/font-display; icons safe svg; reduced motion; budgets. Cases may throw `ThemeCaseSkipped`. Scene helpers: `runSceneSuite`, `recordingContext` from `@dash/module-kit/theme`.
- Cross-theme: `tools/theme-rules.test.ts` (contrast, voice keys, accent text); `e2e/themes.spec.ts` (`pnpm e2e`, not part of `pnpm check`; `check` = lint + typecheck + test).
- Deterministic time: tests inject `now`, `setTimeout`, `matchMedia`.

## Extend here
- New theme: `pnpm new:theme <id>` (scaffolds `themes/<id>` from `tools/templates/theme`, `__ID__`/`__NAME__` replaced; template: one `plain` background, `digital` face, `tokens.css` only). Then add `base.css` to `css`, fill tokens for both modes, add stills, run `pnpm gen` (registry), `pnpm --filter @dash/theme-<id> test`. Shared files to extend: German names for the scenes and clock faces in `apps/web/src/lib/locales/de.ts`, `THEMES` in `e2e/themes.spec.ts`. Pick reference: `themes/default` (minimal) or `themes/space` (full).
- New scene: add `background/<Name>.svelte` (+ `<name>.ts` draw fn using `@dash/ui/scene` / `scene-kit`), register in `theme.ts` `backgrounds` with `staticImage` (+ `staticImageNight`); render stills `node tools/theme-stills.ts <theme> [scene]` (needs Playwright Chromium; 1600x1000, <=150 KB).
- New clock face: `clock/<Name>.svelte` taking `ClockFaceProps`, add to `clockFaces`.
- Tile override: `tiles/<module>.svelte` (optional `export const minSize`), add under `tiles`; module needs `fixtures/tile.json` for the suite.
- String override: add to `strings.ts` under `en` (and `de`); keys per module/shell `t()` calls.
- New token/contract field: shared; change via orchestrator (`packages/contract/**`), update every theme + `tools/templates/theme`.
- Engine behaviour: edit `apps/web/src/theme/*`, test in `apps/web/test/theme/`.
