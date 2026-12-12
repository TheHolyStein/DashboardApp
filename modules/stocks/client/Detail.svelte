<script lang="ts">
  // Stocks detail: pick a symbol and a range for its chart, look symbols up, and (owner with edit) manage price alerts.
  import type { DetailProps } from '@dash/contract';
  import { Button, Chart, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import { RANGES, SYMBOL_RE } from '../manifest.js';
  import type { Direction, HistoryData, Range, SearchData, Settings, Snapshot, ThresholdRow, ThresholdsData } from '../manifest.js';

  let { data, level, isOwner, api, t, locale, timeZone, close }: DetailProps<Snapshot, Settings> = $props();

  const quotes = $derived(data?.quotes ?? []);
  let selected = $state<string | undefined>();
  let range = $state<Range>('1d');
  let points = $state.raw<Array<[number, number]>>([]);
  let chartFailed = $state(false);
  let chartTry = $state(0);

  let term = $state('');
  let results = $state.raw<SearchData['results']>([]);
  let searched = $state(false);
  let searchFailed = $state(false);

  const canEdit = $derived(level === 'edit' && isOwner);
  let thresholds = $state.raw<ThresholdRow[]>([]);
  let thFailed = $state(false);
  let thSymbol = $state('');
  let thDirection = $state<Direction>('above');
  let thPrice = $state('');
  let busy = $state(false);

  const number = $derived(new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const percent = $derived(new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' }));
  function rangeLabel(r: Range): string {
    switch (r) {
      case '1d':
        return t('m.stocks.range.1d', '1 day');
      case '1m':
        return t('m.stocks.range.1m', '1 month');
      case '1y':
        return t('m.stocks.range.1y', '1 year');
    }
  }

  $effect(() => {
    const symbol = selected;
    const r = range;
    void chartTry;
    if (!symbol) return;
    let live = true;
    api.get<HistoryData>('/history', { symbol, range: r }).then(
      (h) => {
        if (!live) return;
        points = h.points;
        chartFailed = false;
      },
      () => {
        if (live) chartFailed = true; // a rejected promise is not caught by a boundary: show it ourselves
      },
    );
    return () => {
      live = false;
    };
  });

  $effect(() => {
    if (!canEdit) return;
    let live = true;
    api.get<ThresholdsData>('/thresholds').then(
      (d) => {
        if (live) thresholds = d.thresholds;
      },
      () => {
        if (live) thFailed = true;
      },
    );
    return () => {
      live = false;
    };
  });

  async function search(): Promise<void> {
    searchFailed = false;
    try {
      results = (await api.get<SearchData>('/search', { q: term.trim() })).results;
      searched = true;
    } catch {
      searchFailed = true;
    }
  }

  let lastAction = $state<(() => Promise<void>) | null>(null);
  const retryAlert = async (): Promise<void> => {
    await lastAction?.();
  };

  const save = serial(async (): Promise<void> => {
    lastAction = save;
    const price = Number(thPrice.replace(',', '.'));
    const symbol = thSymbol.trim().toUpperCase();
    if (!SYMBOL_RE.test(symbol) || !(price > 0)) {
      thFailed = true;
      return;
    }
    busy = true;
    thFailed = false;
    try {
      thresholds = (await api.put<ThresholdsData>('/thresholds', { symbol, direction: thDirection, price })).thresholds;
      thPrice = '';
    } catch {
      thFailed = true;
    } finally {
      busy = false;
    }
  });

  const remove = serial(async (row: ThresholdRow): Promise<void> => {
    lastAction = () => remove(row);
    thFailed = false;
    try {
      await api.post('/thresholds/remove', { symbol: row.symbol, direction: row.direction });
      thresholds = thresholds.filter((x) => !(x.symbol === row.symbol && x.direction === row.direction));
    } catch {
      thFailed = true;
    }
  });

  const chartSeries = $derived([{ label: selected ?? '', points }]);
</script>

<section class="stocks-detail">
  <h2>{t('m.stocks.detail', 'Stocks')}</h2>
  {#if !data}
    <p>{t('m.stocks.loading', 'Loading')}</p>
  {:else if data.needsSetup}
    <p>{t('m.stocks.needsSetup', 'Not set up yet. An admin needs to add the Finnhub API key.')}</p>
  {:else}
    {#if quotes.length === 0}
      <Empty text={t('m.stocks.noQuotes', 'No symbols yet.')} />
    {/if}
    <ul class="list">
      {#each quotes as q (q.symbol)}
        <li>
          <button type="button" class="row" aria-pressed={selected === q.symbol} onclick={() => (selected = q.symbol)}>
            <span class="name" data-user>{q.symbol}</span>
            <span data-value>{number.format(q.price)}</span>
            <span data-value>{percent.format(q.changePct)}</span>
          </button>
        </li>
      {/each}
    </ul>

    {#if selected}
      <div class="ranges" role="group" aria-label={t('m.stocks.range', 'Range')}>
        {#each RANGES as r (r)}
          <button type="button" aria-pressed={range === r} onclick={() => (range = r)}>{rangeLabel(r)}</button>
        {/each}
      </div>
      {#if chartFailed}<InlineError message={t('m.stocks.loadFailed', 'Could not load the chart.')} onretry={() => void chartTry++} />{/if}
      <Chart kind="line" series={chartSeries} height={180} {locale} {timeZone} ariaLabel={t('m.stocks.chart', 'Price history')} />
    {:else}
      <p class="muted">{t('m.stocks.pick', 'Select a symbol to see its history.')}</p>
    {/if}
  {/if}

  <form
    class="search"
    onsubmit={(e) => {
      e.preventDefault();
      if (term.trim()) void search();
    }}
  >
    <label>{t('m.stocks.search', 'Look up a symbol')}<input bind:value={term} maxlength="40" /></label>
    <Button type="submit">{t('m.stocks.find', 'Find')}</Button>
  </form>
  {#if searchFailed}<InlineError message={t('m.stocks.searchFailed', 'The lookup failed.')} onretry={search} />{/if}
  {#if searched && results.length === 0}<Empty text={t('m.stocks.noResults', 'No matches')} />{/if}
  {#if results.length > 0}
    <ul class="list">
      {#each results as r (r.symbol)}
        <li><span data-user>{r.symbol}</span> <span class="muted" data-user>{r.name}</span></li>
      {/each}
    </ul>
  {/if}

  {#if canEdit}
    <h3>{t('m.stocks.alerts', 'Price alerts')}</h3>
    {#if thresholds.length === 0 && !thFailed}
      <Empty text={t('m.stocks.noAlerts', 'No price alerts yet.')} />
    {/if}
    <ul class="list">
      {#each thresholds as row (row.symbol + row.direction)}
        <li class="alert">
          <span data-user>{row.symbol}</span>
          <span>{row.direction === 'above' ? t('m.stocks.above', 'Above') : t('m.stocks.below', 'Below')}</span>
          <span data-value>{number.format(row.price)}</span>
          {#if !row.armed}<span class="muted">{t('m.stocks.fired', 'Fired')}</span>{/if}
          <ConfirmButton size="sm" label={t('m.stocks.remove', 'Remove')} confirmLabel={t('m.stocks.removeSure', 'Remove alert?')} ariaLabel={`${t('m.stocks.remove', 'Remove')} ${row.symbol}`} onconfirm={() => remove(row)} />
        </li>
      {/each}
    </ul>
    <form
      class="alert-form"
      onsubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label>{t('m.stocks.symbol', 'Symbol')}<input bind:value={thSymbol} maxlength="15" required data-edit /></label>
      <label
        >{t('m.stocks.direction', 'Direction')}
        <select bind:value={thDirection} data-edit>
          <option value="above">{t('m.stocks.above', 'Above')}</option>
          <option value="below">{t('m.stocks.below', 'Below')}</option>
        </select></label
      >
      <label>{t('m.stocks.price', 'Price')}<input bind:value={thPrice} inputmode="decimal" required data-edit /></label>
      <Button type="submit" {busy} data-edit>{t('m.stocks.save', 'Save alert')}</Button>
    </form>
    {#if thFailed}<InlineError message={t('m.stocks.alertFailed', 'Could not save the alert.')} onretry={lastAction ? retryAlert : undefined} />{/if}
  {/if}
  <Button onclick={() => close()}>{t('m.stocks.close', 'Close')}</Button>
</section>

<style>
  .stocks-detail {
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg);
  }
  h2,
  h3,
  p {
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
    gap: 0.75rem;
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
  .row[aria-pressed='true'] {
    outline: 2px solid var(--db-accent);
  }
  .name {
    flex: 1;
  }
  .ranges {
    display: flex;
    gap: 0.5rem;
  }
  .ranges button[aria-pressed='true'] {
    outline: 2px solid var(--db-accent);
  }
  @media (pointer: coarse) {
    .row,
    .ranges button {
      min-height: 44px;
    }
  }
  .search,
  .alert-form {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: end;
  }
  label {
    display: grid;
    gap: 0.15rem;
  }
  .alert {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
</style>
