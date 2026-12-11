<script lang="ts" module>
  /** Below two rows the module's own compact tile is used. */
  export const minSize = { w: 2, h: 2 };
</script>

<script lang="ts">
  // Radar: each blip is one latency reading of the last half hour, further out when slower, the newest brightest.
  import type { TileProps } from '@dash/contract';
  import { ArtTile, formatDate } from '@dash/ui/theme-tiles';
  import { blipRadius } from './radar.js';

  interface Snapshot {
    online: boolean;
    since: string;
    latencyMs: number | null;
    lossPct: number;
    down: number | null;
    up: number | null;
    spark: Array<[number, number]>;
    devices: { known: number; unknown: number };
  }
  let { data, t, locale, timeZone, stale }: TileProps<Snapshot> = $props();

  const MAX_BLIPS = 24;
  const blips = $derived.by(() => {
    const recent = (data?.spark ?? []).slice(-MAX_BLIPS);
    return recent.map(([, ms], i) => {
      const a = ((i / MAX_BLIPS) * 2 - 0.5) * Math.PI;
      const r = blipRadius(ms) * 46;
      return { x: Math.cos(a) * r, y: Math.sin(a) * r, o: 0.25 + (0.75 * (i + 1)) / recent.length };
    });
  });
  const num = (v: number): string => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(v);
</script>

{#snippet radar()}
  <div class="scope" class:down={data && !data.online} role="img" aria-label={t('m.network.sparkLabel', 'Latency, last 30 minutes')}>
    {#if data?.online}<div class="sweep"></div>{/if}
    <svg viewBox="-50 -50 100 100" aria-hidden="true">
      {#each [16, 31, 46] as r (r)}<circle class="ring" {r} />{/each}
      <path class="ring" d="M-46 0H46M0 -46V46" />
      {#each blips as b, i (i)}<circle class="blip" cx={b.x} cy={b.y} r="3" opacity={b.o} />{/each}
    </svg>
  </div>
{/snippet}

<ArtTile art={data ? radar : undefined} faded={stale}>
  <div class="text">
    {#if data}
      <p class="state" role="status">
        <strong>{data.online ? t('m.network.online', 'Online') : t('m.network.offline', 'Offline')}</strong>
        {#if data.latencyMs !== null}<span data-value>{num(data.latencyMs)} ms</span>{/if}
      </p>
      {#if !data.online}
        <p>{t('m.network.since', 'Offline since')} <span data-value>{formatDate(data.since, locale, timeZone, { dateStyle: 'medium', timeStyle: 'short' })}</span></p>
      {/if}
      {#if data.devices.unknown > 0}<p class="unknown"><span data-value>{data.devices.unknown}</span> {data.devices.unknown === 1 ? t('m.network.unknownDevice', 'unknown device') : t('m.network.unknownDevices', 'unknown devices')}</p>{/if}
      {#if data.down !== null && data.up !== null}
        <p>{t('m.network.down', 'Download')} <span data-value>{num(data.down)} Mbit/s</span></p>
        <p>{t('m.network.up', 'Upload')} <span data-value>{num(data.up)} Mbit/s</span></p>
      {/if}
      {#if data.lossPct > 0}<p>{t('m.network.loss', 'Packet loss')} <span data-value>{num(data.lossPct)} %</span></p>{/if}
    {:else}
      <p>{t('m.network.loading', 'Loading')}</p>
    {/if}
  </div>
</ArtTile>

<style>
  .text { font-size: 0.85rem; line-height: 1.35; color: var(--db-muted); }
  p { margin: 0; }
  .scope { position: relative; max-width: 16rem; aspect-ratio: 1; margin: 0 auto; container-type: size; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .ring { fill: none; stroke: var(--db-border-color); stroke-width: 0.7; }
  .blip { fill: var(--db-accent); }
  .down .ring { stroke: var(--db-crit); }
  .sweep { position: absolute; inset: 0; margin: auto; width: 92cqmin; height: 92cqmin; border-radius: 50%; background: conic-gradient(transparent 75%, color-mix(in srgb, var(--db-accent) 45%, transparent)); animation: sweep 6s linear infinite; }
  :global(:root:not([data-intensity='full'])) .sweep { animation: none; }
  .state { display: flex; flex-wrap: wrap; gap: 0 0.6rem; font-size: 1rem; color: var(--db-fg); }
  .unknown { color: var(--db-fg); border-left: 3px solid var(--db-warn); padding-left: 0.4rem; }
  @keyframes sweep { to { transform: rotate(1turn); } }
  @media (prefers-reduced-motion: reduce) { .sweep { animation: none; } }
</style>
