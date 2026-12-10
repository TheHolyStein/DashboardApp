<script lang="ts">
  // Network detail: range picker, charts (latency, loss, throughput, DNS), outages, devices, speed tests.
  import type { DetailProps } from '@dash/contract';
  import { Button, Chart, serial } from '@dash/ui';
  import type { HistoryResponse, SeriesName, Snapshot } from '../manifest.js';
  import DeviceList from './DeviceList.svelte';
  import { formatDateTime, formatMs, formatRate, RANGES, type RangeId } from './format.js';
  import Outages from './Outages.svelte';

  let { data, level, isOwner, api, t, locale, timeZone, updatedAt, close }: DetailProps<Snapshot> = $props();

  const canEdit = $derived(level === 'edit' && isOwner);
  let range = $state<RangeId>('24h');
  let history = $state.raw<Partial<Record<SeriesName, Array<[number, number]>>>>({});
  let failed = $state(false);
  let testing = $state(false);
  let testFailed = $state(false);

  const WANTED: SeriesName[] = ['latency', 'loss', 'rx', 'tx', 'dns', 'speed_down'];
  const toMs = $derived(updatedAt ? Date.parse(updatedAt) : null);
  // Reload on a range change or when a new minute of data exists, not on every 10 s snapshot.
  const bucket = $derived(toMs === null ? null : Math.floor(toMs / 60_000));
  let reload = $state(0);

  $effect(() => {
    void reload;
    if (bucket === null || toMs === null) return;
    const to = toMs;
    const from = to - (RANGES.find((r) => r.id === range)?.ms ?? 86_400_000);
    let live = true;
    Promise.all(WANTED.map((series) => api.get<HistoryResponse>('/history', { series, from, to }))).then(
      (all) => {
        if (!live) return;
        history = Object.fromEntries(all.map((h) => [h.series, h.points]));
        failed = false;
      },
      () => {
        if (live) failed = true;
      },
    );
    return () => {
      live = false;
    };
  });

  const line = (name: SeriesName, label: string) => ({ label, points: history[name] ?? [] });
  const charts = $derived([
    { id: 'latency', kind: 'line' as const, title: t('m.network.chartLatency', 'Latency'), unit: ' ms', height: 140, series: [line('latency', t('m.network.latency', 'Latency'))] },
    { id: 'loss', kind: 'bar' as const, title: t('m.network.chartLoss', 'Packet loss'), unit: ' %', height: 80, series: [line('loss', t('m.network.loss', 'Packet loss'))] },
    {
      id: 'throughput', kind: 'line' as const, title: t('m.network.chartThroughput', 'Throughput'), unit: ' Mbit/s', height: 140,
      series: [line('rx', t('m.network.down', 'Download')), line('tx', t('m.network.up', 'Upload'))],
    },
    { id: 'dns', kind: 'line' as const, title: t('m.network.chartDns', 'DNS lookup time'), unit: ' ms', height: 100, series: [line('dns', t('m.network.dns', 'DNS lookup'))] },
  ]);
  const runNow = serial(async (): Promise<void> => {
    testing = true;
    testFailed = false;
    try {
      await api.post('/speedtest');
      reload++;
    } catch {
      testFailed = true;
    } finally {
      testing = false;
    }
  });
  const speeds = $derived(history.speed_down ?? []);
  const lastSpeed = $derived(speeds.at(-1));
</script>

<section class="net">
  <h2>{t('m.network.detail', 'Network')}</h2>
  {#if data}
    <p class="now" role="status">
      <strong>{data.online ? t('m.network.online', 'Online') : t('m.network.offline', 'Offline')}</strong>
      {t('m.network.sinceShort', 'since')} <span data-value>{formatDateTime(data.since, locale, timeZone)}</span>
      {#if data.latencyMs !== null}<span data-value>{formatMs(data.latencyMs, locale)}</span>{/if}
    </p>
  {/if}

  <div class="ranges" role="group" aria-label={t('m.network.range', 'Time range')}>
    {#each RANGES as r (r.id)}
      <button type="button" aria-pressed={range === r.id} onclick={() => (range = r.id)}>{t(r.key, r.label)}</button>
    {/each}
  </div>
  {#if failed}<p role="alert">{t('m.network.historyFailed', 'Could not load the history.')}</p>{/if}

  {#if bucket !== null}
    {#each charts as c (c.id)}
      <section aria-label={c.title}>
        {#if c.series.some((s) => s.points.length > 0)}
          <Chart kind={c.kind} series={c.series} unit={c.unit} height={c.height} {locale} {timeZone} ariaLabel={c.title} />
        {:else}
          <p class="muted"><span>{c.title}</span>: {t('m.network.noData', 'no data in this range')}</p>
        {/if}
      </section>
    {/each}
  {/if}

  <Outages {api} {t} {locale} {timeZone} {updatedAt} />
  <DeviceList {api} {t} {locale} {timeZone} {canEdit} {updatedAt} />

  <section aria-labelledby="net-speed">
    <h4 id="net-speed">{t('m.network.speedtest', 'Speed tests')}</h4>
    {#if speeds.length > 0}
      <Chart kind="line" series={[line('speed_down', t('m.network.down', 'Download'))]} unit=" Mbit/s" height={100} {locale} {timeZone} ariaLabel={t('m.network.chartSpeed', 'Speed test downloads')} />
      {#if lastSpeed}<p class="muted">{t('m.network.lastTest', 'Latest')} <span data-value>{formatRate(lastSpeed[1], locale)}</span></p>{/if}
    {:else}
      <p class="muted">{t('m.network.noSpeed', 'No speed tests in this range.')}</p>
    {/if}
    {#if canEdit}
      <Button busy={testing} onclick={() => void runNow()} data-edit>{t('m.network.runNow', 'Run now')}</Button>
    {/if}
    {#if testFailed}<p role="alert">{t('m.network.testFailed', 'The speed test failed.')}</p>{/if}
  </section>

  <Button onclick={() => close()}>{t('m.network.close', 'Close')}</Button>
</section>

<style>
  .net { display: grid; gap: 0.75rem; }
  .net :global(p), h2 { margin: 0; }
  .muted { color: var(--db-muted); }
  .ranges { display: flex; gap: 0.25rem; flex-wrap: wrap; }
  .ranges button { font: inherit; padding: 0.3rem 0.7rem; border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid currentColor); background: transparent; color: var(--db-fg); cursor: pointer; }
  .ranges button[aria-pressed='true'] { border: 2px solid var(--db-accent); font-weight: 600; }
  .ranges button:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
</style>
