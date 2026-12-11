<script lang="ts">
  // Network tile: online/offline with the time it began, latency, down/up rates, a 30-minute latency line and a badge for
  // unknown devices. At the minimum size (2x1) only the state and the latency show. The shell opens the detail pane.
  import type { TileProps } from '@dash/contract';
  import type { Snapshot } from '../manifest.js';
  import { formatDateTime, formatMs, formatPercent, formatRate } from './format.js';

  let { data, size, t, locale, timeZone, stale }: TileProps<Snapshot> = $props();

  const roomy = $derived(size.h >= 2);
  const points = $derived.by(() => {
    const spark = data?.spark ?? [];
    if (spark.length < 2) return '';
    const xs = spark.map((p) => p[0]);
    const ys = spark.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const xr = Math.max(...xs) - x0 || 1;
    const y0 = Math.min(...ys);
    const yr = Math.max(...ys) - y0 || 1;
    return spark.map(([x, y]) => `${(((x - x0) / xr) * 100).toFixed(1)},${(22 - ((y - y0) / yr) * 20).toFixed(1)}`).join(' ');
  });
</script>

<div class="net" class:stale class:down={data && !data.online}>
  {#if data}
    <p class="state" role="status">
      <span class="dot" aria-hidden="true"></span>
      <strong>{data.online ? t('m.network.online', 'Online') : t('m.network.offline', 'Offline')}</strong>
      {#if data.latencyMs !== null}<span class="lat" data-value>{formatMs(data.latencyMs, locale)}</span>{/if}
    </p>
    {#if !data.online}
      <p class="muted">{t('m.network.since', 'Offline since')} <span data-value>{formatDateTime(data.since, locale, timeZone)}</span></p>
    {/if}
    {#if roomy}
      {#if data.down !== null && data.up !== null}
        <p class="rates">
          <span aria-hidden="true">↓</span> <span class="sr">{t('m.network.down', 'Download')}</span> <span data-value>{formatRate(data.down, locale)}</span>
          <span aria-hidden="true">↑</span> <span class="sr">{t('m.network.up', 'Upload')}</span> <span data-value>{formatRate(data.up, locale)}</span>
        </p>
      {/if}
      {#if data.lossPct > 0}
        <p class="muted">{t('m.network.loss', 'Packet loss')} <span data-value>{formatPercent(data.lossPct, locale)}</span></p>
      {/if}
      {#if points}
        <svg class="spark" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label={t('m.network.sparkLabel', 'Latency, last 30 minutes')}>
          <polyline {points} fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" />
        </svg>
      {/if}
      {#if data.devices.unknown > 0}
        <p class="badge">
          <span data-value>{data.devices.unknown}</span> {data.devices.unknown === 1 ? t('m.network.unknownDevice', 'unknown device') : t('m.network.unknownDevices', 'unknown devices')}
        </p>
      {/if}
    {/if}
  {:else}
    <p class="muted">{t('m.network.loading', 'Loading')}</p>
  {/if}
</div>

<style>
  .net { container-type: inline-size; display: grid; gap: 0.25rem; align-content: safe center; width: 100%; height: 100%; color: var(--db-fg); }
  p { margin: 0; }
  .state { display: flex; align-items: center; gap: 0.5rem; font-size: clamp(1rem, 7cqw, 1.5rem); }
  .dot { width: 0.7em; height: 0.7em; border-radius: 50%; background: var(--db-ok); flex: none; }
  .down .dot { background: var(--db-crit); }
  .lat { margin-left: auto; font-variant-numeric: tabular-nums; }
  .muted { color: var(--db-muted); font-size: 0.9rem; }
  .rates { display: flex; flex-wrap: wrap; gap: 0 0.5rem; font-variant-numeric: tabular-nums; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .spark { width: 100%; height: 1.5rem; color: var(--db-accent); }
  .badge { justify-self: start; padding: 0.05rem 0.5rem; border: 2px solid var(--db-warn); border-radius: var(--db-radius, 999px); background: var(--db-surface-2, transparent); font-size: 0.85rem; }
</style>
