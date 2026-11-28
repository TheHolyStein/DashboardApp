<script lang="ts">
  // Moon detail: the phase, rise and set and the next full and new moon come from the snapshot. The month of phases
  // and the tide curve come from GET /detail (instance-scoped, view level, nothing stored by the viewer).
  import type { DetailProps } from '@dash/contract';
  import type { DetailData, Snapshot } from '../manifest.js';
  import MoonDisc from './MoonDisc.svelte';
  import { formatDateTime, formatDay, formatHeight, formatPercent, formatTime, phaseLabel } from './labels.js';

  let { data, api, t, locale, timeZone, updatedAt }: DetailProps<Snapshot> = $props();

  let detail = $state.raw<DetailData | undefined>();
  let failed = $state(false);

  // Reload when a fresh snapshot arrives. A rejected promise is not caught by a boundary: handle it here.
  $effect(() => {
    void updatedAt;
    let live = true;
    api.get<DetailData>('/detail').then(
      (d) => {
        if (!live) return;
        detail = d;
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

  const name = $derived(data ? phaseLabel(t, data.name) : '');
  const lit = $derived(data ? formatPercent(data.illumination, locale) : '');
  const firstDay = $derived(detail?.month[0]);
  const monthTitle = $derived(
    firstDay ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${firstDay.date}T12:00:00Z`)) : '',
  );
  // 2024-01-01 was a Monday; the grid starts on Monday.
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + i))),
  );
  const lead = $derived(firstDay ? (new Date(`${firstDay.date}T12:00:00Z`).getUTCDay() + 6) % 7 : 0);
  const blanks = $derived(Array.from({ length: lead }, (_, i) => i));

  const kindLabel = (kind: 'high' | 'low'): string => (kind === 'high' ? t('m.moon.highTide', 'High tide') : t('m.moon.lowTide', 'Low tide'));

  // Curve geometry in a 300 x 120 box: x is time, y is height (higher up = higher water).
  const curve = $derived.by(() => {
    const tide = detail?.tide;
    const series = tide?.series;
    const first = series?.[0];
    const last = series?.at(-1);
    if (!tide || !series || !first || !last) return null;
    const t0 = Date.parse(first[0]);
    const span = Math.max(1, Date.parse(last[0]) - t0);
    const heights = series.map((p) => p[1]);
    const lo = Math.min(...heights);
    const hi = Math.max(...heights);
    const range = Math.max(0.01, hi - lo);
    const x = (ms: number): number => Math.min(300, Math.max(0, ((ms - t0) / span) * 300));
    const y = (h: number): number => 110 - ((h - lo) / range) * 100;
    const d = series
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(Date.parse(p[0])).toFixed(1)} ${y(p[1]).toFixed(1)}`)
      .join(' ');
    const marks = tide.extremes.map((e) => ({ x: x(Date.parse(e.at)), y: y(e.heightM), kind: e.kind }));
    return { d, marks };
  });
</script>

<section class="moon">
  {#if data}
    <header class="now">
      <div class="disc">
        <MoonDisc phase={data.phase} southern={data.southern} label={`${name}, ${lit}`} />
      </div>
      <div>
        <h3>{name}</h3>
        <p class="muted">{t('m.moon.lit', 'Illuminated')} <span data-value>{lit}</span></p>
      </div>
    </header>

    <dl class="facts">
      <dt>{t('m.moon.rise', 'Moonrise today')}</dt>
      <dd><span data-value>{data.rise ? formatTime(data.rise, locale, timeZone) : '—'}</span></dd>
      <dt>{t('m.moon.set', 'Moonset today')}</dt>
      <dd><span data-value>{data.set ? formatTime(data.set, locale, timeZone) : '—'}</span></dd>
      <dt>{t('m.moon.nextFull', 'Next full moon')}</dt>
      <dd><span data-value>{formatDay(data.nextFull, locale, timeZone)}</span></dd>
      <dt>{t('m.moon.nextNew', 'Next new moon')}</dt>
      <dd><span data-value>{formatDay(data.nextNew, locale, timeZone)}</span></dd>
    </dl>
    {#if !data.rise && !data.set}
      <p class="muted">{t('m.moon.noHome', 'Set a home location in the module settings for rise and set times.')}</p>
    {/if}
  {/if}

  {#if failed}
    <p role="alert">{t('m.moon.failed', 'Could not load the month and the tides.')}</p>
  {:else if !detail}
    <p class="muted">{t('m.moon.loading', 'Loading')}</p>
  {:else}
    <h3>{monthTitle}</h3>
    <div class="month" role="table" aria-label={monthTitle}>
      <div class="row head" role="row">
        {#each weekdays as wd (wd)}<span role="columnheader">{wd}</span>{/each}
      </div>
      <div class="grid" role="rowgroup">
        {#each blanks as i (i)}<span class="blank" aria-hidden="true"></span>{/each}
        {#each detail.month as day (day.date)}
          <span class="day" role="cell">
            <span class="sym"><MoonDisc phase={day.phase} southern={data?.southern ?? false} /></span>
            <span data-value>{Number(day.date.slice(8))}</span>
          </span>
        {/each}
      </div>
    </div>

    {#if detail.tide && curve}
      <h3>{t('m.moon.tides', 'Tides')} · <span data-user>{detail.tide.place}</span></h3>
      <svg class="curve" viewBox="0 0 300 120" role="img" aria-label={t('m.moon.curve', 'Sea level for the next seven days')}>
        <path d={curve.d} />
        {#each curve.marks as m, i (i)}
          <circle cx={m.x} cy={m.y} r="2.5" class={m.kind} />
        {/each}
      </svg>
      <ul class="extremes">
        {#each detail.tide.extremes as e, i (i)}
          <li>
            {kindLabel(e.kind)} <span data-value>{formatDateTime(e.at, locale, timeZone)}</span>,
            <span data-value>{formatHeight(e.heightM, locale)}</span>
          </li>
        {/each}
      </ul>
      <p class="muted">{t('m.moon.estimate', 'Tide times are model estimates, not for navigation.')}</p>
    {/if}
  {/if}
</section>

<style>
  .moon {
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg);
  }
  h3,
  p,
  dl,
  ul {
    margin: 0;
  }
  .now {
    display: flex;
    align-items: center;
    gap: 1rem;
  }
  .disc {
    width: 6rem;
    flex: none;
  }
  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.25rem 1rem;
  }
  .facts dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
  .muted {
    color: var(--db-muted);
  }
  .month {
    display: grid;
    gap: 0.25rem;
  }
  .row,
  .grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 0.25rem;
    text-align: center;
  }
  .head {
    color: var(--db-muted);
    font-size: 0.75rem;
  }
  .day {
    display: grid;
    justify-items: center;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  .sym {
    width: 1.75rem;
    height: 1.75rem;
  }
  .curve {
    width: 100%;
    height: auto;
    max-height: 9rem;
    fill: none;
    stroke: var(--db-accent);
  }
  .curve circle {
    fill: var(--db-fg);
    stroke: none;
  }
  .extremes {
    padding-left: 1.25rem;
    font-size: 0.9rem;
  }
</style>
