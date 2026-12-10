<script lang="ts">
  // The moon tile's text: phase name, and from 2x2 the lit share, the next full moon and the next tide.
  import type { TileProps } from '@dash/contract';
  import { formatDate, formatPercent, phaseLabel, type MoonData } from './data.js';

  let { tile }: { tile: TileProps<MoonData> } = $props();

  const t = $derived(tile.t);
  const tide = $derived(tile.data?.tide?.next[0]);
</script>

<div class="lines" data-part="moon-lines">
  {#if tile.data}
    <p class="phase">{phaseLabel(t, tile.data.name)}</p>
    {#if tile.size.w >= 2 && tile.size.h >= 2}
      <p>{t('m.moon.lit', 'Illuminated')} <span data-value>{formatPercent(tile.data.illumination, tile.locale)}</span></p>
      <p>{t('m.moon.nextFull', 'Next full moon')} <span data-value>{formatDate(tile.data.nextFull, tile.locale, tile.timeZone, { day: 'numeric', month: 'short' })}</span></p>
      {#if tide}
        <p>
          {tide.kind === 'high' ? t('m.moon.highTide', 'High tide') : t('m.moon.lowTide', 'Low tide')}
          <span data-value>{formatDate(tide.at, tile.locale, tile.timeZone, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
        </p>
      {/if}
    {/if}
  {:else}
    <p>{t('m.moon.loading', 'Loading')}</p>
  {/if}
</div>

<style>
  .lines { font-size: 0.85rem; line-height: 1.35; color: var(--db-muted); }
  p { margin: 0; }
  .phase { color: var(--db-fg); font-size: 0.95rem; font-weight: 600; }
</style>
