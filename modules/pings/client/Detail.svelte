<script lang="ts">
  // Pings detail: every target's state from the snapshot; pick one for its uptime and latency history.
  // Nothing here changes stored data, so there are no edit controls.
  import type { DetailProps } from '@dash/contract';
  import { Button, Chart, Empty, Icon, InlineError, formatDateTime } from '@dash/ui';
  import type { DetailData, HistoryData, Settings, Snapshot } from '../manifest.js';
  import { stateLabel } from './stateLabel.js';

  let { data, api, t, locale, timeZone, updatedAt, close }: DetailProps<Snapshot, Settings> = $props();

  const DAY = 86_400_000;
  const ranges = [
    { key: '24h', ms: DAY },
    { key: '7d', ms: 7 * DAY },
    { key: '30d', ms: 30 * DAY },
  ] as const;

  const targets = $derived(data?.targets ?? []);
  let selected = $state<string | undefined>();
  let rangeMs = $state<number>(DAY);
  let detail = $state.raw<DetailData | undefined>();
  let points = $state.raw<Array<[number, number]>>([]);
  let failed = $state(false);
  let attempt = $state(0);

  const number = $derived(new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }));
  const percent = $derived(new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }));
  const pct = (v: number | null): string => (v === null ? '-' : percent.format(v / 100));

  // The history window ends at the snapshot's time, so the pane never reads the browser clock.
  $effect(() => {
    const id = selected;
    const to = updatedAt ? Date.parse(updatedAt) : Number.NaN;
    const span = rangeMs;
    void attempt;
    if (!id || Number.isNaN(to)) return;
    let live = true;
    Promise.all([
      api.get<DetailData>('/detail', { id }),
      api.get<HistoryData>('/history', { series: `ms:${id}`, from: to - span, to }),
    ]).then(
      ([d, h]) => {
        if (!live) return;
        detail = d;
        points = h.points;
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

  const chartSeries = $derived([{ label: t('m.pings.latency', 'Response time'), points }]);
</script>

<section class="pings-detail">
  <h2>{t('m.pings.detail', 'Pings')}</h2>
  {#if !data}
    <Empty text={t('m.pings.loading', 'Loading')} />
  {:else if targets.length === 0}
    <Empty text={t('m.pings.empty', 'No targets to check')} />
  {:else}
    <ul class="list">
      {#each targets as target (target.id)}
        <li>
          <button type="button" class="row" aria-pressed={selected === target.id} onclick={() => (selected = target.id)}>
            <Icon name={target.icon} size={18} />
            <span class="name" data-user>{target.name}</span>
            <span class="state">{stateLabel(t, target.up)}</span>
            {#if target.ms !== null}<span class="muted" data-value>{number.format(target.ms)} ms</span>{/if}
          </button>
        </li>
      {/each}
    </ul>

    {#if failed}<InlineError message={t('m.pings.loadFailed', 'Could not load the details.')} onretry={() => { attempt++; }} />{/if}

    {#if selected && detail && detail.id === selected}
      <section aria-labelledby="pg-sel">
        <h3 id="pg-sel" data-user>{detail.name}</h3>
        <p class="muted">
          {stateLabel(t, detail.up)}
          {#if detail.since}{t('m.pings.since', 'since')} <span data-value>{formatDateTime(detail.since, { timeZone, locale, style: 'datetime' })}</span>{/if}
        </p>
        <dl class="grid">
          <dt>{t('m.pings.uptime24', 'Uptime, 24 hours')}</dt>
          <dd data-value>{pct(detail.uptime.h24)}</dd>
          <dt>{t('m.pings.uptime30', 'Uptime, 30 days')}</dt>
          <dd data-value>{pct(detail.uptime.d30)}</dd>
        </dl>
        <div class="ranges" role="group" aria-label={t('m.pings.range', 'Time range')}>
          {#each ranges as r (r.key)}
            <Button size="sm" aria-pressed={rangeMs === r.ms} onclick={() => (rangeMs = r.ms)}>
              <span data-value>{r.key}</span>
            </Button>
          {/each}
        </div>
        <Chart kind="line" series={chartSeries} unit=" ms" height={160} {locale} {timeZone} ariaLabel={t('m.pings.chart', 'Response time')} />
      </section>
    {:else if !selected}
      <p class="muted">{t('m.pings.pick', 'Select a target to see its history.')}</p>
    {/if}
  {/if}
  <Button onclick={() => close()}>{t('m.pings.close', 'Close')}</Button>
</section>

<style>
  .pings-detail {
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg);
  }
  h2,
  h3,
  p,
  dl {
    margin: 0;
  }
  .muted {
    color: var(--db-muted);
  }
  .list {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    padding: 0.4rem 0.5rem;
    border: 1px solid var(--db-border-color, currentColor);
    border-radius: var(--db-radius, 0.5rem);
    background: var(--db-surface-2, transparent);
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  @media (pointer: coarse) {
    .row {
      min-height: 44px;
    }
  }
  .row[aria-pressed='true'] {
    outline: 2px solid var(--db-accent);
  }
  .name {
    flex: 1;
    min-width: 0;
  }
  .state {
    font-weight: 600;
  }
  .grid {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.25rem 1rem;
  }
  dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
  .ranges {
    display: flex;
    gap: 0.5rem;
  }
</style>
