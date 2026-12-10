<script lang="ts">
  // The moon tile. At the minimum size (1x1) only the disc and the phase name show; from 2x2 come the lit share,
  // the next full moon and, when a tide point is set, the next high or low tide.
  import type { TileProps } from '@dash/contract';
  import type { Snapshot } from '../manifest.js';
  import MoonDisc from './MoonDisc.svelte';
  import { formatDateTime, formatDay, formatPercent, phaseLabel } from './labels.js';

  let { data, size, t, locale, timeZone }: TileProps<Snapshot> = $props();

  const roomy = $derived(size.w >= 2 && size.h >= 2);
  const name = $derived(data ? phaseLabel(t, data.name) : '');
  const lit = $derived(data ? formatPercent(data.illumination, locale) : '');
  const next = $derived(data?.tide?.next[0]);
</script>

<div class="moon">
  {#if data}
    <div class="disc">
      <MoonDisc phase={data.phase} southern={data.southern} label={`${name}, ${lit}`} />
    </div>
    <p class="phase">{name}</p>
    {#if roomy}
      <p class="muted">
        {t('m.moon.lit', 'Illuminated')} <span data-value>{lit}</span>
      </p>
      <p class="muted">
        {t('m.moon.nextFull', 'Next full moon')} <span data-value>{formatDay(data.nextFull, locale, timeZone)}</span>
      </p>
      {#if next}
        <p class="muted">
          {next.kind === 'high' ? t('m.moon.highTide', 'High tide') : t('m.moon.lowTide', 'Low tide')}
          <span data-value>{formatDateTime(next.at, locale, timeZone)}</span>
        </p>
      {/if}
    {/if}
  {:else}
    <p class="muted">{t('m.moon.loading', 'Loading')}</p>
  {/if}
</div>

<style>
  .moon {
    container-type: size;
    display: grid;
    gap: 0.25rem;
    align-content: safe center;
    justify-items: center;
    width: 100%;
    height: 100%;
    color: var(--db-fg);
    text-align: center;
  }
  p {
    margin: 0;
  }
  .disc {
    width: clamp(2rem, min(40cqw, 45cqh), 9rem);
    aspect-ratio: 1;
  }
  .phase {
    font-weight: 600;
  }
  .muted {
    color: var(--db-muted);
    font-size: 0.85rem;
  }
</style>
