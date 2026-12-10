<script lang="ts" module>
  /** Below two rows the module's own compact tile is used. */
  export const minSize = { w: 2, h: 2 };
</script>

<script lang="ts">
  // Atmospheric readout: the temperature between today's extremes, inside a ring of the next twelve hours with the rain marked.
  import type { TileProps } from '@dash/contract';
  import { ArtTile, WeatherLines, conditionLabel, forecastOf, formatTemp, useNow, type WeatherData, type WeatherSettings } from '@dash/ui/theme-tiles';
  import { gaugeFraction, precipHour } from './gauge.js';

  let tile: TileProps<WeatherData, WeatherSettings> = $props();

  const SWEEP = 270;
  const f = $derived(forecastOf(tile.data));
  const ticker = useNow(() => false);
  const at = $derived(f ? gaugeFraction(f.now.tempC, f.today.minC, f.today.maxC) : 0.5);
  const wet = $derived(precipHour(f?.nextPrecip?.at, ticker.now));
  const hours = Array.from({ length: 12 }, (_, i) => i);
</script>

{#snippet gauge()}
  {#if f}
    <svg viewBox="-50 -50 100 100" role="img" aria-label={`${conditionLabel(tile.t, f.now.condition)}, ${formatTemp(f.now.tempC, f.units, tile.locale)}`}>
      {#each hours as i (i)}<line class="hour" class:wet={wet === i} x1="0" y1="-48" x2="0" y2={wet === i ? -40 : -44} transform={`rotate(${i * 30})`} />{/each}
      <circle class="track" r="34" pathLength="360" stroke-dasharray={`${SWEEP} 360`} transform="rotate(135)" />
      <circle class="value" r="34" pathLength="360" stroke-dasharray={`${at * SWEEP} 360`} transform="rotate(135)" />
      <path class="needle" d="M-2.5 -26L0 -32L2.5 -26z" transform={`rotate(${at * SWEEP - SWEEP / 2})`} data-needle={at.toFixed(2)} />
      <text class="temp" y="5" data-value>{formatTemp(f.now.tempC, f.units, tile.locale)}</text>
      <text class="cond" y="20">{conditionLabel(tile.t, f.now.condition)}</text>
    </svg>
  {/if}
{/snippet}

<ArtTile art={f ? gauge : undefined} faded={tile.stale}>
  <WeatherLines {tile} />
</ArtTile>

<style>
  circle { fill: none; stroke-width: 3; }
  .track { stroke: var(--db-surface-2); }
  .value { stroke: var(--db-accent); }
  .needle { fill: var(--db-fg); }
  .hour { stroke: var(--db-muted); stroke-width: 1; }
  .wet { stroke: var(--db-accent-2); stroke-width: 4; }
  text { text-anchor: middle; fill: var(--db-fg); }
  .temp { font: 700 18px var(--db-font-display); letter-spacing: -0.5px; }
  .cond { font: 10px var(--db-font-body); }
</style>
