<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import { Empty } from '@dash/ui';
  import type { Settings, Snapshot } from '../manifest.js';
  import { dueWords, formatDay, formatMoney } from './format.js';

  let { data, t, locale, settings }: TileProps<Snapshot, Settings> = $props();

  const upcoming = $derived((data?.bills ?? []).filter((b) => b.active).slice(0, settings?.count ?? 3));
  const totals = $derived(data?.totals ?? []);
</script>

<section>
  {#if !data}
    <p>{t('m.bills.loading', 'Loading')}</p>
  {:else if upcoming.length === 0}
    <Empty text={t('m.bills.empty', 'No bills yet')} />
  {:else}
    <ul>
      {#each upcoming as bill (bill.id)}
        <li class:overdue={bill.days < 0}>
          <span class="name" data-user>{bill.name}</span>
          <span class="amount" data-value>{formatMoney(locale, bill.amountCents, bill.currency)}</span>
          <span class="when"><span data-value>{formatDay(locale, bill.nextDue)}</span> · {dueWords(t, bill.days)}{#if bill.autopay} · {t('m.bills.autopay', 'Autopay')}{/if}</span>
        </li>
      {/each}
    </ul>
    {#each totals as total (total.currency)}
      <p class="total">{t('m.bills.monthly', 'Per month')}: <strong data-value>{formatMoney(locale, total.monthlyCents, total.currency)}</strong></p>
    {/each}
  {/if}
</section>

<style>
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
  li { display: grid; grid-template-columns: 1fr auto; column-gap: 0.5rem; }
  .name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .amount { text-align: end; font-variant-numeric: tabular-nums; }
  .when { grid-column: 1 / -1; color: var(--db-muted); font-size: 0.85em; }
  .overdue .when { color: var(--db-crit, var(--db-fg)); font-weight: 600; }
  .total { margin: 0.5rem 0 0; }
</style>
