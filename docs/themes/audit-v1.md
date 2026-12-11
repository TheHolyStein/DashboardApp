# Accessibility and theme audit v1 (release task R3)

Run with `pnpm e2e a11y` (`e2e/a11y.spec.ts`, axe-core via `@axe-core/playwright`) against the production build, 2026-12-11.
Themes come from the generated registry (default, gloomy, medieval, space); each runs in day and night. Dashboard data
comes from the modules' `fixtures/tile.json` through a fake event stream (no network). Axe: serious and critical violations only.

## Results

| Check | default | gloomy | medieval | space |
|---|---|---|---|---|
| axe: detail pane (day / night) | pass / pass | pass / pass | pass / pass | pass / pass |
| axe: settings dialog (day / night) | pass / pass | pass / pass | pass / pass | pass / pass |
| axe: login page (day / night) | pass / pass | pass / pass | pass / pass | pass / pass |
| axe: dashboard (day / night) | FAIL / FAIL (D1) | FAIL / FAIL (D1) | FAIL / FAIL (D1) | FAIL / FAIL (D1) |
| reduced motion: `data-intensity=static`, no running animation > 50 ms or endless, no rAF loop, pane open | pass | pass | pass | pass |
| 360 px: no sideways scroll (dashboard, 9 settings sections, pane, login), day / night | pass / pass | pass / pass | pass / pass | pass / pass |
| 360 px: pane fills the screen, day / night | pass / pass | pass / pass | pass / pass | pass / pass |

Theme-independent checks (default theme):

| Check | Result |
|---|---|
| Keyboard: every tile reachable by Tab with a visible focus, pane opens with Enter, closes with Escape, focus returns to opener | pass |
| Keyboard: edit mode on/off, tile remove dialog opened and cancelled | pass |
| Keyboard: move a tile in edit mode | FAIL (D2), `test.fixme` |
| Keyboard: sign out through the account menu | pass |
| 360 px tap targets >= 44 px | FAIL (D3), `test.fixme` |

## Defects found (product code is not changed by this task; the tests are `test.fixme`)

- D1 axe `scrollable-region-focusable` (serious) on the dashboard in all 8 theme x mode combinations: the body of the Clock and
  Weather tiles (`section[data-module-id=clock|weather] .body`, weather `.layout .text`) scrolls but cannot be focused by keyboard.
  Fix: `tabindex="0"` with a label on the scrolling container, or stop it overflowing, in the shared tile frame and the weather tile.
- D2 Edit mode moves and resizes tiles by pointer drag only (gridstack; `apps/web/src/lib/grid.ts`, `apps/web/src/shell/Grid.svelte`
  have no key handling). Fix: keyboard move/resize controls per tile in edit mode.
- D3 At 360 px many controls are below 44 px: page tabs 37 px high, top-bar icon buttons 35-41 x 37, tile opener buttons 21 px high,
  tile settings 32x32, pane close 29x30, pane tabs 41 px, buttons and inputs 39-41 px. Fix: raise control minimums to 44 px for narrow or coarse-pointer viewports.

Contrast: axe `color-contrast` found nothing serious on the pane, settings and login surfaces in any theme and mode. On the dashboard
it is checked too, but the fixme'd dashboard test stops at D1 for the listed rule only; no contrast violation was reported there.
Scenes draw on a canvas behind the tiles, which axe cannot sample, so contrast over scenes still needs the manual screenshot pass.
