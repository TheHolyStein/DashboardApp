<script lang="ts" module>
  /** Below two rows the module's own compact tile is used. */
  export const minSize = { w: 2, h: 2 };
</script>

<script lang="ts">
  // A coat of arms: temperature in the chief, the condition as the charge, the next rain in the base.
  import type { TileProps } from '@dash/contract';
  import { ArtTile, WeatherLines, conditionLabel, forecastOf, formatDate, formatTemp, type WeatherData, type WeatherSettings } from '@dash/ui/theme-tiles';
  import { EMBLEMS } from './emblems.js';

  let tile: TileProps<WeatherData, WeatherSettings> = $props();

  const f = $derived(forecastOf(tile.data));
</script>

{#snippet shield()}
  {#if f}
    <svg viewBox="4 2 92 112" role="img" aria-label={`${conditionLabel(tile.t, f.now.condition)}, ${formatTemp(f.now.tempC, f.units, tile.locale)}`}>
      <path class="field" d="M8 5H92V58C92 84 74 101 50 112C26 101 8 84 8 58z" />
      <path class="chief" d="M8 5H92V32H8z" />
      <path class="rim" d="M8 32H92M8 5H92V58C92 84 74 101 50 112C26 101 8 84 8 58z" />
      <g class="charge" data-emblem={f.now.condition}><path d={EMBLEMS[f.now.condition]} /></g>
      <text class="temp" y="26" x="50" data-value>{formatTemp(f.now.tempC, f.units, tile.locale)}</text>
      {#if f.nextPrecip}<text class="rain" y="98" x="50" data-value>{formatDate(f.nextPrecip.at, tile.locale, tile.timeZone, { timeStyle: 'short' })}</text>{/if}
    </svg>
  {/if}
{/snippet}

<ArtTile art={f ? shield : undefined} faded={tile.stale}>
  {#if f && tile.size.h >= 3}<p class="cond">{conditionLabel(tile.t, f.now.condition)}</p>{/if}
  <WeatherLines {tile} />
</ArtTile>

<style>
  .field { fill: #7b1e1e; }
  .chief { fill: #e9c568; }
  .rim { fill: none; stroke: var(--db-border-color); stroke-width: 3; }
  .charge { fill: #f0d283; }
  text { text-anchor: middle; font-family: var(--db-font-display); }
  .temp { font-size: 22px; fill: #3b2412; }
  .rain { font-size: 10px; fill: #f7e6b8; }
  .cond { margin: 0; font-size: 1.1rem; line-height: 1.2; }
</style>
