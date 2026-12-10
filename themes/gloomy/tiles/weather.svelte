<script lang="ts" module>
  /** Below two rows the module's own compact tile is used. */
  export const minSize = { w: 2, h: 2 };
</script>

<script lang="ts">
  // An engraved barometer: the needle stands between storm and fair.
  import type { TileProps } from '@dash/contract';
  import { ArtTile, WeatherLines, conditionLabel, forecastOf, formatTemp, useNow, type WeatherData, type WeatherSettings } from '@dash/ui/theme-tiles';
  import { SEGMENTS, barometer, segmentAt } from './barometer.js';

  let tile: TileProps<WeatherData, WeatherSettings> = $props();

  const f = $derived(forecastOf(tile.data));
  const ticker = useNow(() => false);
  const hours = $derived(f?.nextPrecip ? (Date.parse(f.nextPrecip.at) - ticker.now.getTime()) / 3_600_000 : null);
  const angle = $derived(f ? barometer(f.now.condition, hours) : 0);
  const ticks = Array.from({ length: 41 }, (_, i) => i * 6 - 120);
</script>

{#snippet dial()}
  {#if f}
    <svg viewBox="-50 -50 100 100" role="img" aria-label={`${conditionLabel(tile.t, f.now.condition)}, ${formatTemp(f.now.tempC, f.units, tile.locale)}`}>
      <defs><path id="gloomy-baro-{tile.instanceId}" d="M-15.5 26.8A31 31 0 1 1 15.5 26.8" /></defs>
      <circle class="rim" r="48.5" />
      <circle class="hair" r="46" />
      {#each ticks as deg (deg)}<line class="tick" x1="0" y1="-44" x2="0" y2={deg % 60 === 0 ? -35 : -41} transform={`rotate(${deg})`} />{/each}
      {#each SEGMENTS as s (s.id)}
        <text class="seg" class:now={segmentAt(angle) === s.id}><textPath href="#gloomy-baro-{tile.instanceId}" startOffset={`${((s.mid + 150) / 300) * 100}%`}>{tile.t(`m.weather.barometer.${s.id}`, s.label)}</textPath></text>
      {/each}
      <path class="needle" d="M-1.5 10L0 -36L1.5 10z" transform={`rotate(${angle})`} data-segment={segmentAt(angle)} />
      <circle class="pin" r="2.6" />
      <text class="temp" y="31" data-value>{formatTemp(f.now.tempC, f.units, tile.locale)}</text>
    </svg>
  {/if}
{/snippet}

<ArtTile art={f ? dial : undefined} faded={tile.stale}>
  {#if f && tile.size.h >= 3}<p class="cond">{conditionLabel(tile.t, f.now.condition)}</p>{/if}
  <WeatherLines {tile} />
</ArtTile>

<style>
  .rim { fill: none; stroke: var(--db-fg); stroke-width: 1; }
  .hair { fill: none; stroke: var(--db-muted); stroke-width: 0.4; }
  .tick { stroke: var(--db-muted); stroke-width: 0.6; }
  .needle { fill: var(--db-accent); }
  .pin { fill: var(--db-fg); }
  text { text-anchor: middle; font-family: var(--db-font-display); fill: var(--db-fg); }
  .seg { font-size: 9px; fill: var(--db-muted); }
  .now { font-weight: 600; fill: var(--db-fg); }
  .temp { font-size: 17px; font-variant-numeric: lining-nums; }
  .cond { margin: 0; font-size: 1.1rem; line-height: 1.2; }
</style>
