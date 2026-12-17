<script lang="ts">
  // Bills detail: totals, the bill list with mark paid / edit / delete, the add-or-edit form and the payment history.
  // Edit controls carry data-edit and exist only at level edit; the server enforces the level on every change.
  import { untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import { CADENCES, type Cadence, type Settings, type Snapshot } from '../manifest.js';
  import { currencyDigits } from '../currency.js';
  import { cadenceLabels, dueWords, formatDay, formatMoney, fromCents, toCents } from './format.js';

  let { data: pushed, level, isOwner, api, t, locale }: DetailProps<Snapshot, Settings> = $props();

  const canEdit = $derived(level === 'edit' && isOwner);
  const cadences = $derived(cadenceLabels(t));

  // A pushed snapshot always replaces what a change answered with; the answer only bridges the gap until the push.
  let fresh = $state.raw<Snapshot | undefined>(undefined);
  $effect.pre(() => {
    void pushed;
    untrack(() => (fresh = undefined));
  });
  const data = $derived(fresh ?? pushed);

  let failed = $state(false);
  let conflict = $state(false);
  let busy = $state(false);
  let editing = $state<string | null>(null);
  let name = $state('');
  let amount = $state('');
  let currency = $state('');
  let cadence = $state<Cadence>('monthly');
  let nextDue = $state('');
  let category = $state('');
  let autopay = $state(false);
  let notes = $state('');
  let active = $state(true);
  let invalid = $state(false);

  function reset(): void {
    editing = null;
    name = amount = category = notes = nextDue = '';
    currency = '';
    cadence = 'monthly';
    autopay = false;
    active = true;
    invalid = false;
  }

  function edit(id: string): void {
    const b = data?.bills.find((x) => x.id === id);
    if (!b) return;
    editing = id;
    name = b.name;
    amount = fromCents(b.amountCents, currencyDigits(b.currency));
    currency = b.currency;
    cadence = b.cadence;
    nextDue = b.nextDue;
    category = b.category;
    autopay = b.autopay;
    notes = b.notes;
    active = b.active;
    invalid = false;
  }

  // serial(): changes run one after another so a quick second click never races the first.
  const run = serial(async (fn: () => Promise<unknown>): Promise<void> => {
    busy = true;
    failed = false;
    conflict = false;
    try {
      await fn();
      fresh = await api.get<Snapshot>('/bills');
    } catch (err) {
      failed = true; // a svelte:boundary does not catch async errors: report them here
      // Someone else changed the bill first: show the current state instead of the stale one.
      if ((err as { code?: string } | null)?.code === 'conflict') {
        conflict = true;
        try {
          fresh = await api.get<Snapshot>('/bills');
        } catch {
          /* the next push reloads it */
        }
      }
    } finally {
      busy = false;
    }
  });

  async function save(): Promise<void> {
    const cents = toCents(amount, currencyDigits((currency.trim() || data?.defaultCurrency || 'EUR').toUpperCase()));
    if (cents === null || !name.trim() || !nextDue) {
      invalid = true;
      return;
    }
    invalid = false;
    const body = {
      name,
      amountCents: cents,
      ...(currency.trim() ? { currency } : {}),
      cadence,
      nextDue,
      category,
      autopay,
      notes,
      active,
    };
    const id = editing;
    await run(() => (id ? api.patch(`/bills/${id}`, body) : api.post('/bills', body)));
    if (!failed) reset();
  }
</script>

<section>
  <h2>{t('m.bills.detail', 'Bills')}</h2>

  {#if conflict}<InlineError message={t('m.bills.conflict', 'This bill was changed elsewhere. The list was reloaded.')} />{:else if failed}<InlineError message={t('m.bills.failed', 'Could not save.')} />{/if}

  {#if !data}
    <p>{t('m.bills.loading', 'Loading')}</p>
  {:else}
    {#each data.totals as total (total.currency)}
      <div class="totals">
        <p>{t('m.bills.monthlyTotal', 'Monthly total')}: <strong data-value>{formatMoney(locale, total.monthlyCents, total.currency)}</strong></p>
        <ul>
          {#each total.categories as c (c.category)}
            <li>
              {#if c.category === ''}{t('m.bills.uncategorized', 'Uncategorized')}{:else}<span data-user>{c.category}</span>{/if}:
              <span data-value>{formatMoney(locale, c.cents, total.currency)}</span>
            </li>
          {/each}
        </ul>
      </div>
    {/each}

    {#if data.bills.length === 0}
      <Empty text={t('m.bills.empty', 'No bills yet')} />
    {:else}
      <ul class="bills">
        {#each data.bills as bill (bill.id)}
          <li class:overdue={bill.active && bill.days < 0} class:inactive={!bill.active}>
            <span class="name" data-user>{bill.name}</span>
            <span class="amount" data-value>{formatMoney(locale, bill.amountCents, bill.currency)}</span>
            <span class="meta">
              {cadences[bill.cadence]} · <span data-value>{formatDay(locale, bill.nextDue, true)}</span>
              {#if bill.active} · {dueWords(t, bill.days)}{:else} · {t('m.bills.inactive', 'Paused')}{/if}
              {#if bill.autopay} · {t('m.bills.autopay', 'Autopay')}{/if}
              {#if bill.category} · <span data-user>{bill.category}</span>{/if}
            </span>
            {#if bill.notes}<span class="meta" data-user>{bill.notes}</span>{/if}
            {#if canEdit}
              <span class="actions" data-edit>
                <Button size="sm" disabled={busy} onclick={() => void run(() => api.post(`/bills/${bill.id}/pay`, { dueDate: bill.nextDue }))}>{t('m.bills.markPaid', 'Mark paid')}</Button>
                <Button size="sm" variant="ghost" onclick={() => edit(bill.id)}>{t('m.bills.edit', 'Edit')}</Button>
                <ConfirmButton
                  size="sm"
                  label={t('m.bills.delete', 'Delete')}
                  confirmLabel={t('m.bills.deleteSure', 'Delete?')}
                  ariaLabel={t('m.bills.deleteBill', 'Delete bill')}
                  onconfirm={() => void run(() => api.delete(`/bills/${bill.id}`))}
                />
              </span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if canEdit}
      <form
        data-edit
        onsubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h3>{editing ? t('m.bills.editBill', 'Edit bill') : t('m.bills.addBill', 'Add bill')}</h3>
        <label>{t('m.bills.name', 'Name')}<input bind:value={name} maxlength="80" required /></label>
        <label>{t('m.bills.amount', 'Amount')}<input bind:value={amount} inputmode="decimal" required /></label>
        <label>{t('m.bills.currency', 'Currency')}<input bind:value={currency} maxlength="3" placeholder={data.defaultCurrency} /></label>
        <label>
          {t('m.bills.cadence', 'Repeats')}
          <select bind:value={cadence}>
            {#each CADENCES as c (c)}<option value={c}>{cadences[c]}</option>{/each}
          </select>
        </label>
        <label>{t('m.bills.nextDue', 'Next due')}<input type="date" bind:value={nextDue} required /></label>
        <label>{t('m.bills.category', 'Category')}<input bind:value={category} maxlength="40" /></label>
        <label>{t('m.bills.notes', 'Notes')}<input bind:value={notes} maxlength="500" /></label>
        <label class="check"><input type="checkbox" bind:checked={autopay} />{t('m.bills.autopayLabel', 'Pays automatically')}</label>
        <label class="check"><input type="checkbox" bind:checked={active} />{t('m.bills.activeLabel', 'Active')}</label>
        {#if invalid}<p role="alert">{t('m.bills.invalid', 'Enter a name, an amount like 12.50 and a date.')}</p>{/if}
        <Button type="submit" {busy}>{editing ? t('m.bills.save', 'Save') : t('m.bills.add', 'Add')}</Button>
        {#if editing}<Button type="button" variant="ghost" onclick={reset}>{t('m.bills.cancel', 'Cancel')}</Button>{/if}
      </form>
    {/if}

    <h3>{t('m.bills.history', 'Payment history')}</h3>
    {#if data.payments.length === 0}
      <Empty text={t('m.bills.noPayments', 'No payments yet')} />
    {:else}
      <ul class="history">
        {#each data.payments as p (p.id)}
          <li>
            <span data-user>{p.billName}</span>
            <span data-value>{formatMoney(locale, p.amountCents, p.currency)}</span>
            <span class="meta">
              {t('m.bills.paidFor', 'for')} <span data-value>{formatDay(locale, p.dueDate, true)}</span>
              · {t('m.bills.paidOn', 'paid')} <span data-value>{formatDay(locale, p.paidAt.slice(0, 10), true)}</span>
              {#if p.paidBy} · {t('m.bills.paidBy', 'by')} <span data-user>{p.paidBy}</span>{/if}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  ul { list-style: none; margin: 0 0 1rem; padding: 0; }
  .bills li, .history li { display: grid; grid-template-columns: 1fr auto; column-gap: 0.5rem; padding: 0.4rem 0; border-bottom: 1px solid var(--db-border); }
  .name { font-weight: 600; }
  .amount { text-align: end; font-variant-numeric: tabular-nums; }
  .meta { grid-column: 1 / -1; color: var(--db-muted); font-size: 0.85em; }
  .actions { grid-column: 1 / -1; display: flex; gap: 0.4rem; flex-wrap: wrap; }
  .overdue .meta { color: var(--db-crit, var(--db-fg)); }
  .inactive { opacity: 0.7; }
  form { display: grid; gap: 0.5rem; max-width: 24rem; margin: 1rem 0; }
  label { display: grid; gap: 0.2rem; }
  .check { display: flex; align-items: center; gap: 0.4rem; }
  input, select { min-height: 2.25rem; }
  input:focus-visible, select:focus-visible { outline: 2px solid var(--db-focus, var(--db-accent)); outline-offset: 1px; }
  @media (pointer: coarse) { input, select { min-height: 44px; } }
</style>
