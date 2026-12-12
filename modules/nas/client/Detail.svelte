<script lang="ts">
  // NAS detail: health, volumes with RAID type and usage history, the disk table and system info.
  // Read-only: nothing here changes the NAS, so there are no edit controls.
  import type { DetailProps } from '@dash/contract';
  import { Button, Chart, Empty, InlineError } from '@dash/ui';
  import type { NasReading, Snapshot } from '../server/adapter.js';
  import DiskRow from './DiskRow.svelte';
  import { formatBytes, formatPct, formatTemp, formatUptime, hintLabel, statusLabel, TOKEN } from './format.js';

  let { data, updatedAt, isOwner, t, api, locale, timeZone, close }: DetailProps<Snapshot> = $props();

  const DAY = 86_400_000;
  const RANGES = [
    { key: '24h', ms: DAY, label: '24 hours' },
    { key: '7d', ms: 7 * DAY, label: '7 days' },
    { key: '30d', ms: 30 * DAY, label: '30 days' },
  ] as const;

  let reading = $state<NasReading | undefined>();
  let failed = $state(false);
  let attempt = $state(0);
  let range = $state<(typeof RANGES)[number]['key']>('7d');
  let history = $state<Record<string, Array<[number, number]>>>({});

  const snap = $derived(data && data.needsSetup !== true ? data : undefined);
  const setup = $derived(data?.needsSetup === true ? data : undefined);
  const badge = $derived(snap ? (snap.online ? snap.status : 'failed') : 'ok');

  let generation = 0;
  $effect(() => {
    void updatedAt; // a new snapshot means a new reading
    void attempt;
    if (setup) return;
    const mine = ++generation;
    api.get<NasReading>('/detail').then(
      (r) => {
        if (mine === generation) {
          reading = r;
          failed = false;
        }
      },
      () => {
        if (mine === generation) failed = true;
      },
    );
  });

  $effect(() => {
    const volumes = reading?.volumes ?? [];
    const ms = RANGES.find((r) => r.key === range)?.ms ?? DAY;
    const to = updatedAt ? Date.parse(updatedAt) : Number.NaN;
    if (!Number.isFinite(to)) return;
    const mine = generation;
    for (const v of volumes) {
      api.get<{ points: Array<[number, number]> }>('/history', { series: `used:${v.id}`, from: to - ms, to }).then(
        (h) => {
          if (mine === generation) history = { ...history, [v.id]: h.points };
        },
        () => undefined,
      );
    }
  });

  const series = (id: string): Array<{ label: string; points: Array<[number, number]> }> => [
    { label: t('m.nas.used', 'used'), points: (history[id] ?? []).map(([x, v]): [number, number] => [x, Math.round(v / 1e8) / 10]) },
  ];
</script>

<section class="nas">
  {#if setup}
    <Empty text={hintLabel(t, setup.hint, isOwner)} />
  {:else if snap}
    <header>
      <span class="badge" data-status={badge} style:--badge={TOKEN[badge]}>
        {snap.online ? statusLabel(t, snap.status) : t('m.nas.offline', 'Offline')}
      </span>
      {#if snap.status !== 'ok'}<span data-user>{snap.detail}</span>{/if}
    </header>

    {#if reading}
      <section aria-labelledby="nas-sys">
        <h4 id="nas-sys">{t('m.nas.system', 'System')}</h4>
        <dl>
          <dt>{t('m.nas.model', 'Model')}</dt><dd data-user>{reading.model}</dd>
          <dt>{t('m.nas.dsm', 'Software')}</dt><dd data-user>{reading.dsmVersion}</dd>
          <dt>{t('m.nas.uptime', 'Uptime')}</dt><dd data-value>{formatUptime(reading.uptimeSec, locale)}</dd>
          {#if reading.tempC !== null}
            <dt>{t('m.nas.temperature', 'Temperature')}</dt><dd data-value>{formatTemp(reading.tempC, locale)}</dd>
          {/if}
        </dl>
      </section>

      <section aria-labelledby="nas-vol">
        <h4 id="nas-vol">{t('m.nas.volumes', 'Volumes')}</h4>
        <div class="ranges" role="group" aria-label={t('m.nas.range', 'History range')}>
          {#each RANGES as r (r.key)}
            <Button size="sm" variant={range === r.key ? 'primary' : 'ghost'} aria-pressed={range === r.key} onclick={() => (range = r.key)}>
              {t(`m.nas.range.${r.key}`, r.label)}
            </Button>
          {/each}
        </div>
        {#each reading.volumes as v (v.id)}
          <article>
            <h5><span data-user>{v.name}</span> <span class="muted">{t('m.nas.raid', 'RAID')} <span data-user>{v.raid}</span></span></h5>
            <p>
              <span data-value>{formatBytes(v.usedBytes, locale)}</span> / <span data-value>{formatBytes(v.totalBytes, locale)}</span>
              (<span data-value>{formatPct(v.totalBytes > 0 ? (v.usedBytes / v.totalBytes) * 100 : 0, locale)}</span>)
              {statusLabel(t, v.status)}
            </p>
            <Chart kind="area" series={series(v.id)} unit=" GB" height={120} {locale} {timeZone} ariaLabel={t('m.nas.chartUsed', 'Storage used over time')} />
          </article>
        {/each}
      </section>

      <section aria-labelledby="nas-disks">
        <h4 id="nas-disks">{t('m.nas.disks', 'Disks')}</h4>
        <table>
          <thead>
            <tr>
              <th scope="col">{t('m.nas.disk', 'Disk')}</th>
              <th scope="col">{t('m.nas.model', 'Model')}</th>
              <th scope="col">{t('m.nas.state', 'Status')}</th>
              <th scope="col">{t('m.nas.smart', 'SMART')}</th>
              <th scope="col">{t('m.nas.temperature', 'Temperature')}</th>
              <th scope="col">{t('m.nas.badSectors', 'Bad sectors')}</th>
            </tr>
          </thead>
          <tbody>
            {#each reading.disks as disk (disk.id)}
              <DiskRow {disk} {t} {locale} />
            {/each}
          </tbody>
        </table>
      </section>
    {:else if failed}
      <InlineError message={t('m.nas.noReading', 'No reading yet')} onretry={() => { attempt++; }} />
    {:else}
      <Empty text={t('m.nas.loading', 'Loading')} />
    {/if}
  {:else}
    <Empty text={t('m.nas.loading', 'Loading')} />
  {/if}
  <Button onclick={() => close()}>{t('m.nas.close', 'Close')}</Button>
</section>

<style>
  .nas { display: grid; gap: 1rem; color: var(--db-fg); }
  h4, h5, p, dl { margin: 0; }
  header { display: flex; align-items: center; gap: 0.75rem; }
  .badge { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.1rem 0.6rem; border: 2px solid var(--badge, var(--db-border)); border-radius: 999px; font-weight: 600; }
  .badge::before { content: ''; inline-size: 0.55rem; block-size: 0.55rem; border-radius: 50%; background: var(--badge, var(--db-muted)); }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.2rem 1rem; }
  dt, .muted { color: var(--db-muted); }
  dd { margin: 0; }
  .ranges { display: flex; gap: 0.25rem; margin-block: 0.5rem; }
  article { margin-block: 0.75rem; }
  table { border-collapse: collapse; inline-size: 100%; }
  thead th { text-align: start; color: var(--db-muted); font-weight: normal; padding: 0.25rem 0.5rem; }
</style>
