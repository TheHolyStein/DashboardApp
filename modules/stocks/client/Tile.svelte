<script lang="ts">
  // Stocks tile: one line per symbol with price, the day's change (worded sign, not colour alone) and an optional sparkline.
  import type { TileProps } from '@dash/contract';
  import type { Settings, Snapshot } from '../manifest.js';

  let { data, size, t, locale }: TileProps<Snapshot, Settings> = $props();

  const number = $derived(new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const percent = $derived(new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' }));
  const quotes = $derived((data?.quotes ?? []).slice(0, size.h < 2 ? 1 : 15));

  /** SVG points of a sparkline in a 100 x 24 box. */
  function path(spark: Array<[number, number]>): string {
    if (spark.length < 2) return '';
    const ys = spark.map((p) => p[1]);
    const lo = Math.min(...ys);
    const span = Math.max(...ys) - lo || 1;
    const t0 = spark[0]?.[0] ?? 0;
    const tSpan = (spark.at(-1)?.[0] ?? t0 + 1) - t0 || 1;
    return spark.map(([x, y]) => `${(((x - t0) / tSpan) * 100).toFixed(1)},${(22 - ((y - lo) / span) * 20).toFixed(1)}`).join(' ');
  }
  function direction(pct: number): 'up' | 'down' | 'flat' {
    if (pct > 0) return 'up';
    if (pct < 0) return 'down';
    return 'flat';
  }
  function word(pct: number): string {
    if (pct > 0) return t('m.stocks.up', 'Up');
    if (pct < 0) return t('m.stocks.down', 'Down');
    return t('m.stocks.flat', 'Unchanged');
  }
</script>

<div class="stocks">
  {#if !data}
    <p class="muted">{t('m.stocks.loading', 'Loading')}</p>
  {:else if data.needsSetup}
    <p class="muted">{t('m.stocks.needsSetup', 'Not set up yet. An admin needs to add the Finnhub API key.')}</p>
  {:else if quotes.length === 0}
    <p class="muted">{t('m.stocks.empty', 'No prices yet')}</p>
  {:else}
    <ul>
      {#each quotes as q (q.symbol)}
        <li class={direction(q.changePct)}>
          <span class="sym" data-user>{q.symbol}</span>
          <span class="price" data-value>{number.format(q.price)}</span>
          <span class="chg"><span class="word">{word(q.changePct)}</span> <span data-value>{percent.format(q.changePct)}</span></span>
          {#if q.spark.length > 1}
            <svg class="spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><polyline points={path(q.spark)} fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" /></svg>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .stocks {
    container-type: inline-size;
    width: 100%;
    height: 100%;
    overflow: hidden;
    color: var(--db-fg);
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--db-muted);
  }
  ul {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: minmax(3.5rem, auto) 1fr auto;
    align-items: center;
    column-gap: 0.5rem;
  }
  .sym {
    font-weight: 600;
  }
  .price {
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .chg {
    font-variant-numeric: tabular-nums;
  }
  .up .chg {
    color: var(--db-ok, var(--db-fg));
  }
  .down .chg {
    color: var(--db-danger, var(--db-fg));
  }
  .spark {
    display: none;
    grid-column: 1 / -1;
    width: 100%;
    height: 1rem;
    color: var(--db-accent);
  }
  @container (min-width: 14rem) {
    li {
      grid-template-columns: minmax(3.5rem, auto) 1fr auto 5rem;
    }
    .spark {
      display: block;
      grid-column: auto;
    }
  }
  @container (max-width: 11rem) {
    .word {
      display: none;
    }
  }
</style>
