<script lang="ts">
  // Server health detail: the live figures from the snapshot, and one history chart per series from GET /history.
  // Nothing here changes stored data, so there are no edit controls.
  import type { DetailProps } from '@dash/contract';
  import { Button, Chart, Empty, InlineError } from '@dash/ui';
  import { SERIES, type History, type SeriesName, type Snapshot } from '../manifest.js';
  import { formatDateTime, formatNumber, formatPct, formatTemp, formatUptime } from './format.js';

  let { data, api, t, locale, timeZone, updatedAt }: DetailProps<Snapshot> = $props();

  const HOUR = 3_600_000;
  const RANGES = [
    { id: '1h', ms: HOUR },
    { id: '24h', ms: 24 * HOUR },
    { id: '7d', ms: 7 * 24 * HOUR },
    { id: '30d', ms: 30 * 24 * HOUR },
  ] as const;
  const names = $derived<Record<SeriesName, string>>({
    cpu: t('m.server-health.cpu', 'CPU'),
    mem: t('m.server-health.mem', 'Memory'),
    temp: t('m.server-health.temp', 'Temp'),
    disk: t('m.server-health.disk', 'Disk'),
  });
  const units: Record<SeriesName, string> = { cpu: ' %', mem: ' %', temp: ' °C', disk: ' %' };
  const current = $derived<Record<SeriesName, string> | null>(
    data
      ? {
          cpu: data.cpuPct === null ? '-' : formatPct(data.cpuPct, locale),
          mem: formatPct(data.memPct, locale),
          temp: formatTemp(data.tempC, locale),
          disk: formatPct(data.diskPct, locale),
        }
      : null,
  );

  let range = $state<(typeof RANGES)[number]['id']>('24h');
  let history = $state.raw<Partial<Record<SeriesName, History>>>({});
  let failed = $state(false);
  let attempt = $state(0);

  // Reload when the range changes or a fresh snapshot arrives. The end of the range is the snapshot's own time
  // (the server's clock); without one the server's default of the last 24 hours applies.
  $effect(() => {
    void attempt;
    const ms = RANGES.find((r) => r.id === range)?.ms ?? 24 * HOUR;
    const end = updatedAt ? Date.parse(updatedAt) : NaN;
    const query = Number.isFinite(end) ? { from: end - ms, to: end } : {};
    let live = true;
    Promise.all(SERIES.map((series) => api.get<History>('/history', { series, ...query }))).then(
      (all) => {
        if (!live) return;
        history = Object.fromEntries(all.map((h) => [h.series, h]));
        failed = false;
      },
      () => {
        if (live) failed = true; // a rejected promise is not caught by a boundary: show it ourselves
      },
    );
    return () => {
      live = false;
    };
  });
</script>

<section class="sh">
  <h3>{t('m.server-health.detail', 'Server health')}</h3>
  {#if data}
    <ul class="facts">
      <li>{t('m.server-health.uptime', 'Up')} <span data-value>{formatUptime(data.uptimeSec)}</span></li>
      <li>{t('m.server-health.load', 'Load')} <span data-value>{formatNumber(data.load1, locale, 2)}</span></li>
      <li>{t('m.server-health.appMem', 'Dashboard memory')} <span data-value>{formatNumber(data.appRssMb, locale)} MB</span></li>
      <li>
        {t('m.server-health.backup', 'Backup')}
        {#if data.lastBackupAt}
          <span data-value>{formatDateTime(data.lastBackupAt, locale, timeZone)}</span>
        {:else}
          {t('m.server-health.noBackup', 'none yet')}
        {/if}
      </li>
    </ul>
  {:else}
    <Empty text={t('m.server-health.loading', 'Loading')} />
  {/if}

  <div class="ranges" role="group" aria-label={t('m.server-health.range', 'History range')}>
    {#each RANGES as r (r.id)}
      <Button size="sm" aria-pressed={range === r.id} onclick={() => (range = r.id)}><span data-value>{r.id}</span></Button>
    {/each}
  </div>
  {#if failed}<InlineError message={t('m.server-health.loadFailed', 'Could not load the history.')} onretry={() => { attempt++; }} />{/if}

  {#each SERIES as series (series)}
    {@const h = history[series]}
    <section aria-labelledby={`sh-${series}`}>
      <h4 id={`sh-${series}`}>{names[series]} <span data-value>{current?.[series] ?? ''}</span></h4>
      {#if h}
        <Chart
          kind="line"
          series={[{ label: names[series], points: h.points }]}
          unit={units[series]}
          height={110}
          {locale}
          {timeZone}
          ariaLabel={names[series]}
        />
      {/if}
    </section>
  {/each}
</section>

<style>
  .sh {
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg);
  }
  h3,
  h4 {
    margin: 0;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ranges {
    display: flex;
    gap: 0.5rem;
  }
</style>
