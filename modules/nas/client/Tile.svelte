<script lang="ts">
  // NAS tile. At the minimum size (2x1) the badge and usage bar show; from two rows up come free space,
  // temperature and the disks. Nothing here is interactive: the shell's tile frame opens the detail view.
  import type { TileProps } from '@dash/contract';
  import { Empty } from '@dash/ui';
  import type { Snapshot } from '../server/adapter.js';
  import { formatBytes, formatPct, formatTemp, hintLabel, statusLabel, TOKEN } from './format.js';

  let { data, size, isOwner, t, locale, stale }: TileProps<Snapshot> = $props();

  const snap = $derived(data && data.needsSetup !== true ? data : undefined);
  const setup = $derived(data?.needsSetup === true ? data : undefined);
  const roomy = $derived(size.h >= 2);
  const badge = $derived(snap ? (snap.online ? snap.status : 'failed') : 'ok');
</script>

<div class="nas" class:stale>
  {#if setup}
    <Empty text={hintLabel(t, setup.hint, isOwner)} />
  {:else if snap}
    <div class="row">
      <span class="badge" data-status={badge} style:--badge={TOKEN[badge]}>
        {snap.online ? statusLabel(t, snap.status) : t('m.nas.offline', 'Offline')}
      </span>
      {#if snap.tempC !== null}<span class="temp" data-value>{formatTemp(snap.tempC, locale)}</span>{/if}
    </div>
    <div
      class="bar"
      role="meter"
      aria-label={t('m.nas.usage', 'Storage used')}
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={snap.usedPct}
    >
      <span class="fill" style:inline-size="{snap.usedPct}%"></span>
    </div>
    <p class="used"><span data-value>{formatPct(snap.usedPct, locale)}</span> {t('m.nas.used', 'used')}</p>
    {#if roomy}
      <p class="muted">{t('m.nas.free', 'Free')} <span data-value>{formatBytes(snap.freeBytes, locale)}</span></p>
      {#if snap.status !== 'ok'}<p class="muted" data-user>{snap.detail}</p>{/if}
      <ul class="disks">
        {#each snap.disks as d (d.name)}
          <li data-status={d.status}><span data-user>{d.name}</span> {statusLabel(t, d.status)}</li>
        {/each}
      </ul>
    {/if}
  {:else}
    <Empty text={t('m.nas.loading', 'Loading')} />
  {/if}
</div>

<style>
  .nas { display: grid; gap: 0.35rem; align-content: safe center; inline-size: 100%; block-size: 100%; color: var(--db-fg); }
  p { margin: 0; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
  .badge {
    display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.1rem 0.6rem;
    border: 2px solid var(--badge, var(--db-border)); border-radius: 999px; font-weight: 600;
  }
  .badge::before { content: ''; inline-size: 0.55rem; block-size: 0.55rem; border-radius: 50%; background: var(--badge, var(--db-muted)); }
  .temp, .muted { color: var(--db-muted); }
  .bar { block-size: 0.6rem; border-radius: 999px; background: var(--db-surface-2, var(--db-border)); overflow: hidden; }
  .fill { display: block; block-size: 100%; background: var(--db-accent); }
  .disks { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; font-size: 0.9rem; }
  .disks li[data-status='warning'], .disks li[data-status='failing'] { color: var(--db-fg); border-inline-start: 3px solid var(--db-warn); padding-inline-start: 0.35rem; }
  .disks li[data-status='failed'] { border-inline-start: 3px solid var(--db-crit); padding-inline-start: 0.35rem; }
</style>
