<script lang="ts">
  // Server health tile. At 2x1 only the four headline figures show; from two rows up come uptime, load and the backup age.
  // Nothing in the tile is interactive: the shell's tile frame opens the detail pane.
  import type { TileProps } from '@dash/contract';
  import { Empty } from '@dash/ui';
  import type { Snapshot } from '../manifest.js';
  import { formatDateTime, formatNumber, formatPct, formatTemp, formatUptime } from './format.js';

  let { data, size, t, locale, timeZone, stale }: TileProps<Snapshot> = $props();
  const roomy = $derived(size.h >= 2);
</script>

<div class="sh" class:stale>
  {#if data}
    <dl class="main">
      <div><dt>{t('m.server-health.cpu', 'CPU')}</dt><dd data-value>{data.cpuPct === null ? '-' : formatPct(data.cpuPct, locale)}</dd></div>
      <div><dt>{t('m.server-health.mem', 'Memory')}</dt><dd data-value>{formatPct(data.memPct, locale)}</dd></div>
      <div><dt>{t('m.server-health.temp', 'Temp')}</dt><dd data-value>{formatTemp(data.tempC, locale)}</dd></div>
      <div><dt>{t('m.server-health.disk', 'Disk')}</dt><dd data-value>{formatPct(data.diskPct, locale)}</dd></div>
    </dl>
    {#if roomy}
      <p class="muted">
        {t('m.server-health.uptime', 'Up')} <span data-value>{formatUptime(data.uptimeSec)}</span>
        / {t('m.server-health.load', 'Load')} <span data-value>{formatNumber(data.load1, locale, 2)}</span>
      </p>
      <p class="muted">
        {t('m.server-health.backup', 'Backup')}
        {#if data.lastBackupAt}
          <span data-value>{formatDateTime(data.lastBackupAt, locale, timeZone)}</span>
        {:else}
          {t('m.server-health.noBackup', 'none yet')}
        {/if}
      </p>
    {/if}
  {:else}
    <Empty text={t('m.server-health.loading', 'Loading')} />
  {/if}
</div>

<style>
  .sh {
    container-type: inline-size;
    display: grid;
    gap: 0.25rem;
    align-content: safe center;
    width: 100%;
    height: 100%;
    color: var(--db-fg);
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--db-fg-muted, var(--db-fg));
    font-size: 0.85em;
  }
  .stale {
    opacity: 0.7;
  }
  dl {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(4.5rem, 1fr));
    gap: 0.25rem 0.75rem;
    margin: 0;
  }
  dl div {
    display: grid;
  }
  dt {
    font-size: 0.8em;
    color: var(--db-fg-muted, var(--db-fg));
  }
  dd {
    margin: 0;
    font-size: 1.25em;
    font-weight: 600;
  }
</style>
