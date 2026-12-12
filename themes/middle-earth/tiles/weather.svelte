<script lang="ts" module>
  /** Below two rows the module's own compact tile is used. */
  export const minSize = { w: 2, h: 2 };
</script>

<script lang="ts">
  // The sky as a traveller would note it: a pen drawing of the weather, the temperature beneath, a line of report.
  import type { TileProps } from '@dash/contract';
  import { ArtTile, WeatherLines, conditionLabel, forecastOf, formatTemp, type WeatherData, type WeatherSettings } from '@dash/ui/theme-tiles';
  import { SKIES, report } from './weather.js';

  let tile: TileProps<WeatherData, WeatherSettings> = $props();

  const f = $derived(forecastOf(tile.data));
  const sky = $derived(f ? SKIES[f.now.condition] : undefined);
  const rays = Array.from({ length: 12 }, (_, i) => i * 30);
</script>

{#snippet drawing()}
  {#if f && sky}
    <svg viewBox="0 0 100 108" role="img" aria-label={`${conditionLabel(tile.t, f.now.condition)}, ${formatTemp(f.now.tempC, f.units, tile.locale)}`} data-sky={f.now.condition}>
      {#if sky.sun}
        <g class="sun" transform={sky.cloud ? 'translate(0 0)' : 'translate(0 8)'}>
          <circle cx="50" cy="42" r="15" />
          <path d="M42 41c2 4 6 6 11 5M46 36c3-1 5 0 7 2" />
          {#each rays as deg (deg)}<path d={deg % 90 === 0 ? 'M50 16v-8' : 'M50 20v-5'} transform={`rotate(${deg} 50 42)`} />{/each}
        </g>
      {/if}
      {#if sky.cloud}
        <path class="cloud" d="M26 66C14 66 10 52 22 48c1-12 17-16 24-8 4-8 20-6 22 6 12-2 18 14 6 20z" />
        <path class="hatch" d="M30 60l6-6M40 62l8-8M52 62l8-8M62 60l6-6" />
      {/if}
      {#if sky.lines}<path class={['lines', f.now.condition === 'storm' && 'bolt']} d={sky.lines} />{/if}
      <text class="temp" x="50" y="105" data-value>{formatTemp(f.now.tempC, f.units, tile.locale)}</text>
    </svg>
  {/if}
{/snippet}

<ArtTile art={f ? drawing : undefined} faded={tile.stale}>
  {#if f && tile.size.h >= 3}<p class="cond" data-report>{report(f.now.condition, tile.locale)}</p>{/if}
  <WeatherLines {tile} />
</ArtTile>

<style>
  svg { overflow: visible; }
  path, circle { fill: none; stroke: var(--db-fg); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .sun circle { fill: var(--db-surface-2); stroke: var(--db-accent); }
  .sun path { stroke: var(--db-accent); }
  .cloud { fill: var(--db-surface-2); }
  .hatch { stroke-width: 1; opacity: 0.55; }
  .lines { stroke: var(--db-accent-2); }
  .bolt { stroke: var(--db-accent); fill: var(--db-accent); stroke-width: 1.4; }
  .temp { font: 400 15px var(--db-font-display); fill: var(--db-fg); stroke: none; text-anchor: middle; letter-spacing: 0.04em; }
  .cond { margin: 0; font-family: var(--db-font-heading); font-size: 0.95rem; line-height: 1.25; letter-spacing: 0.04em; color: var(--db-accent); }
</style>
