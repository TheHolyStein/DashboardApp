<script lang="ts" module>
  /** Below two rows the module's own compact tile is used. */
  export const minSize = { w: 2, h: 2 };
</script>

<script lang="ts">
  // The weather as a small ink drawing, told in a few gentle words.
  import type { TileProps } from '@dash/contract';
  import { ArtTile, WeatherLines, conditionLabel, forecastOf, formatTemp, type WeatherData, type WeatherSettings } from '@dash/ui/theme-tiles';
  import { SKETCHES } from './sky.js';
  import { voice } from './voice.js';

  let tile: TileProps<WeatherData, WeatherSettings> = $props();

  const f = $derived(forecastOf(tile.data));
  /** A strong wind outranks a plain clear or cloudy sky. */
  const windy = $derived(((f?.now as { windKph?: number } | undefined)?.windKph ?? 0) >= 32 && (f?.now.condition === 'clear' || f?.now.condition === 'cloudy'));
  const kind = $derived(f ? (windy ? 'wind' : f.now.condition) : 'clear');
  const sketch = $derived(SKETCHES[kind]);
  const words = $derived(voice(kind, tile.locale));
</script>

{#snippet drawing()}
  {#if f}
    <svg viewBox="0 0 100 100" role="img" aria-label={`${conditionLabel(tile.t, f.now.condition)}, ${formatTemp(f.now.tempC, f.units, tile.locale)}`}>
      {#each sketch.washes as w (w.d)}<path class={`wash ${w.tone}`} d={w.d} transform="translate(2 2)" />{/each}
      {#each sketch.lines as d (d)}<path class="ink" {d} />{/each}
      <text class="temp" x="50" y="96" text-anchor="middle" data-value>{formatTemp(f.now.tempC, f.units, tile.locale)}</text>
    </svg>
  {/if}
{/snippet}

<ArtTile art={f ? drawing : undefined} faded={tile.stale}>
  {#if f && tile.size.h >= 3}<p class="voice">{words}</p>{/if}
  <WeatherLines {tile} />
</ArtTile>

<style>
  .ink { fill: none; stroke: var(--db-fg); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  .wash { stroke: none; opacity: 0.75; }
  .honey { fill: #e8b04c; }
  .rain { fill: #7fa7c4; }
  .cloud { fill: #d5e2e8; }
  :global(:root[data-mode='night']) .cloud { fill: #46707f; }
  :global(:root[data-mode='night']) .rain { fill: #5b88a8; }
  .temp { fill: var(--db-fg); font: 18px var(--db-font-display); }
  .voice { margin: 0 0 0.2rem; font-style: italic; font-size: 0.95rem; line-height: 1.3; }
</style>
