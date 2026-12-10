// `@dash/ui/theme-tiles`: the wording and data handling that every theme's clock, weather and moon override shares, so a
// theme only draws. Uses the same `m.<module>.*` text keys as the modules' own tiles. Themes may not import module code,
// so the parts of the snapshots used here are described again.
export { default as ArtTile } from './ArtTile.svelte';
export { default as ClockExtras } from './ClockExtras.svelte';
export { default as WeatherLines } from './WeatherLines.svelte';
export { default as MoonLines } from './MoonLines.svelte';
export { identityT as identityTranslate, useT } from '../context.js';
export * from './data.js';
export * from './wall-clock.js';
export * from './now.svelte.js';
