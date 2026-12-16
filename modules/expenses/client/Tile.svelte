<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { Snapshot } from '../manifest.js';
  import { formatMoney } from './money.js';

  // The snapshot is household-wide (the same for everyone). Whose balance to show is the viewer's, found through /me.
  let { data, stale, t, locale, api }: TileProps<Snapshot> = $props();

  let me = $state<string | null>(null);
  $effect(() => {
    api
      .get<{ userId: string }>('/me')
      .then((r) => (me = r.userId))
      .catch(() => undefined); // without it the tile shows the household view
  });

  const mine = $derived(data && me ? (data.balances.find((b) => b.userId === me)?.cents ?? 0) : null);
  const money = (c: number) => (data ? formatMoney(Math.abs(c), data.currency, locale) : '');
</script>

<section class:stale>
  <h3>{t('m.expenses.title', 'Expenses')}</h3>
  {#if data}
    {#if mine === null}
      <p>{t('m.expenses.count', 'Expenses so far')} <span data-value>{data.count}</span></p>
    {:else if mine > 0}
      <p class="owed">{t('m.expenses.owed', 'You are owed')} <strong data-value>{money(mine)}</strong></p>
    {:else if mine < 0}
      <p class="owe">{t('m.expenses.owe', 'You owe')} <strong data-value>{money(mine)}</strong></p>
    {:else}
      <p>{t('m.expenses.square', 'All square')}</p>
    {/if}
    {#if data.last}
      <p class="last">
        {t('m.expenses.last', 'Last')}: <span data-user>{data.last.description}</span>
        <span data-value>{money(data.last.amount)}</span>, <span data-user>{data.last.payerName}</span>
      </p>
    {:else}
      <p class="last">{t('m.expenses.none', 'No expenses yet')}</p>
    {/if}
  {:else}
    <p>{t('m.expenses.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .last { color: var(--db-muted, #4a5260); font-size: 0.9em; }
  strong { font-size: 1.3em; }
  p { margin: 0.2em 0; }
</style>
