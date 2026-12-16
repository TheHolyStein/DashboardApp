<script lang="ts">
  import { untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, UserChip, formatDateTime } from '@dash/ui';
  import type { Snapshot } from '../manifest.js';
  import { centsText, formatMoney, parseCents } from './money.js';

  let { data, level, t, api, locale, close }: DetailProps<Snapshot> = $props();

  type Overview = {
    currency: string;
    me: string;
    users: Array<{ id: string; name: string }>;
    balances: Array<{ userId: string; name: string; cents: number }>;
    transfers: Array<{ from: string; to: string; amount: number }>;
    totals: Record<'current' | 'previous', { month: string; total: number; byCategory: Array<{ category: string | null; cents: number }> }>;
    categories: string[];
    settlements: Array<{ id: string; from: string; to: string; amount: number; date: string; canDelete: boolean }>;
  };
  type Wire = {
    id: string; description: string; amount: number; payer: string; participants: string[]; shares: number[] | null;
    date: string; category: string | null; canEdit: boolean;
  };

  let ov = $state<Overview | null>(null);
  let items = $state<Wire[]>([]);
  let error = $state('');
  let formError = $state('');
  let busy = $state(false);
  let recording = $state(false);

  let q = $state('');
  let fCategory = $state('');
  let fPayer = $state('');

  let editId = $state<string | null>(null);
  let desc = $state('');
  let amountText = $state('');
  let payer = $state('');
  let date = $state('');
  let category = $state('');
  let split = $state<'equal' | 'shares'>('equal');
  let chosen = $state<Record<string, boolean>>({});
  let weights = $state<Record<string, number>>({});

  const name = (id: string): string => ov?.users.find((u) => u.id === id)?.name ?? t('m.expenses.former', 'Former member');
  // Who the form lists: the current users, plus (when editing) removed users already on the expense, in stored order,
  // so saving unchanged keeps every share and balance identical.
  let kept = $state<string[]>([]);
  const formUsers = $derived.by(() => {
    const cur = (ov?.users ?? []).map((u) => u.id);
    return [...kept, ...cur.filter((id) => !kept.includes(id))];
  });
  const money = (c: number): string => formatMoney(c, ov?.currency ?? 'EUR', locale);
  const canEdit = $derived(level === 'edit');

  async function load(): Promise<void> {
    error = '';
    try {
      const query: Record<string, string> = {};
      if (q.trim()) query['q'] = q.trim();
      if (fCategory) query['category'] = fCategory;
      if (fPayer) query['payer'] = fPayer;
      const [o, l] = await Promise.all([api.get<Overview>('/overview'), api.get<{ items: Wire[] }>('/expenses', query)]);
      ov = o;
      items = l.items;
      if (!payer) payer = o.me;
      if (Object.keys(chosen).length === 0) chosen = Object.fromEntries(o.users.map((u) => [u.id, true]));
    } catch {
      error = t('m.expenses.loadFailed', 'Could not load expenses.');
    }
  }

  $effect(() => {
    void data; // a pushed snapshot means something changed
    void q; void fCategory; void fPayer;
    untrack(() => void load());
  });

  function reset(): void {
    editId = null; kept = []; desc = ''; amountText = ''; date = ''; category = ''; split = 'equal'; weights = {};
    payer = ov?.me ?? '';
    chosen = Object.fromEntries((ov?.users ?? []).map((u) => [u.id, true]));
    formError = '';
  }

  function startEdit(e: Wire): void {
    kept = [...new Set([...e.participants, e.payer])]; editId = e.id; desc = e.description; amountText = centsText(e.amount); payer = e.payer; date = e.date; category = e.category ?? '';
    split = e.shares ? 'shares' : 'equal';
    chosen = Object.fromEntries(e.participants.map((id) => [id, true]));
    weights = Object.fromEntries(e.participants.map((id, i) => [id, e.shares?.[i] ?? 1]));
    formError = '';
  }

  async function submit(): Promise<void> {
    const amount = parseCents(amountText);
    const participants = formUsers.filter((id) => chosen[id]);
    if (!desc.trim() || amount === null || participants.length === 0) {
      formError = t('m.expenses.invalid', 'Enter a description, an amount and at least one participant.');
      return;
    }
    const body = {
      description: desc.trim(), amount, payer, participants, split,
      ...(split === 'shares' ? { shares: participants.map((id) => Math.max(1, Math.round(weights[id] ?? 1))) } : {}),
      ...(date ? { date } : {}),
      category: category.trim() || null,
    };
    busy = true;
    formError = '';
    try {
      if (editId) await api.put(`/expenses/${editId}`, body);
      else await api.post('/expenses', body);
      reset();
      await load();
    } catch {
      formError = t('m.expenses.failed', 'Could not save.');
    } finally {
      busy = false;
    }
  }

  async function run(fn: () => Promise<unknown>): Promise<void> {
    error = '';
    try {
      await fn();
      await load();
    } catch {
      error = t('m.expenses.failed', 'Could not save.');
    }
  }

  const removeExpense = (id: string) => run(() => api.delete(`/expenses/${id}`));
  async function record(tr: { from: string; to: string; amount: number }): Promise<void> {
    if (recording) return;
    recording = true;
    try {
      await run(() => api.post('/settlements', tr));
    } finally {
      recording = false;
    }
  }
  const removeSettlement = (id: string) => run(() => api.delete(`/settlements/${id}`));
  const day = (d: string): string => formatDateTime(`${d}T12:00:00Z`, { timeZone: 'UTC', locale, style: 'date' });
</script>

<section>
  <h2>{t('m.expenses.detail', 'Expenses')}</h2>
  {#if error}<InlineError message={error} onretry={load} />{/if}

  {#if ov}
    <h3>{t('m.expenses.balances', 'Balances')}</h3>
    <ul class="plain">
      {#each ov.balances as b (b.userId)}
        <li>
          <UserChip id={b.userId} name={name(b.userId)} size="sm" />
          <span data-user>{name(b.userId)}</span>
          <span data-value class:pos={b.cents > 0} class:neg={b.cents < 0}>{money(b.cents)}</span>
        </li>
      {/each}
    </ul>

    <h3>{t('m.expenses.settle', 'Settle up')}</h3>
    {#if ov.transfers.length === 0}
      <Empty text={t('m.expenses.square', 'All square')} />
    {:else}
      <ul class="plain">
        {#each ov.transfers as tr (tr.from + tr.to)}
          <li>
            <span data-user>{name(tr.from)}</span> {t('m.expenses.pays', 'pays')} <span data-user>{name(tr.to)}</span>
            <span data-value>{money(tr.amount)}</span>
            {#if canEdit}<span data-edit><Button size="sm" busy={recording} disabled={recording} onclick={() => record(tr)}>{t('m.expenses.record', 'Record')}</Button></span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if ov.settlements.length > 0}
      <details>
        <summary>{t('m.expenses.settlements', 'Recorded settlements')}</summary>
        <ul class="plain">
          {#each ov.settlements as s (s.id)}
            <li>
              <span data-value>{day(s.date)}</span> <span data-user>{name(s.from)}</span> → <span data-user>{name(s.to)}</span>
              <span data-value>{money(s.amount)}</span>
              {#if canEdit && s.canDelete}
                <span data-edit><ConfirmButton label={t('m.expenses.delete', 'Delete')} size="sm" onconfirm={() => removeSettlement(s.id)} /></span>
              {/if}
            </li>
          {/each}
        </ul>
      </details>
    {/if}

    <h3>{t('m.expenses.months', 'Spending by month')}</h3>
    <div class="months">
      {#each [ov.totals.current, ov.totals.previous] as m (m.month)}
        <div>
          <strong data-value>{m.month}: {money(m.total)}</strong>
          <ul class="plain">
            {#each m.byCategory as c (c.category ?? '')}
              <li>
                {#if c.category}<span data-user>{c.category}</span>{:else}{t('m.expenses.uncategorized', 'No category')}{/if}
                <span data-value>{money(c.cents)}</span>
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </div>

    {#if canEdit}
      <form
        data-edit
        onsubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h3>{editId ? t('m.expenses.editTitle', 'Edit expense') : t('m.expenses.add', 'Add expense')}</h3>
        <label>{t('m.expenses.description', 'Description')}<input bind:value={desc} maxlength="80" required /></label>
        <label>{t('m.expenses.amount', 'Amount')}<input bind:value={amountText} inputmode="decimal" required /></label>
        <label>
          {t('m.expenses.payer', 'Paid by')}
          <select bind:value={payer}>{#each formUsers as id (id)}<option value={id}>{name(id)}</option>{/each}</select>
        </label>
        <label>{t('m.expenses.date', 'Date')}<input type="date" bind:value={date} /></label>
        <label>
          {t('m.expenses.category', 'Category')}
          <input bind:value={category} maxlength="30" list="expenses-cats" />
          <datalist id="expenses-cats">{#each ov.categories as c (c)}<option value={c}></option>{/each}</datalist>
        </label>
        <fieldset>
          <legend>{t('m.expenses.split', 'Split')}</legend>
          <label class="inline"><input type="radio" bind:group={split} value="equal" />{t('m.expenses.equal', 'Equally')}</label>
          <label class="inline"><input type="radio" bind:group={split} value="shares" />{t('m.expenses.byShares', 'By shares')}</label>
          {#each formUsers as id (id)}
            <div class="row">
              <label class="inline"><input type="checkbox" bind:checked={chosen[id]} /><span data-user>{name(id)}</span></label>
              {#if split === 'shares' && chosen[id]}
                <input type="number" min="1" max="1000" step="1" value={weights[id] ?? 1} oninput={(e) => (weights[id] = Number(e.currentTarget.value))} aria-label={t('m.expenses.shares', 'Shares')} />
              {/if}
            </div>
          {/each}
        </fieldset>
        {#if formError}<p role="alert">{formError}</p>{/if}
        <Button type="submit" {busy}>{editId ? t('m.expenses.save', 'Save') : t('m.expenses.addButton', 'Add')}</Button>
        {#if editId}<Button type="button" variant="ghost" onclick={reset}>{t('m.expenses.cancel', 'Cancel')}</Button>{/if}
      </form>
    {/if}

    <h3>{t('m.expenses.list', 'Expenses')}</h3>
    <div class="filters">
      <input type="search" bind:value={q} placeholder={t('m.expenses.search', 'Search')} aria-label={t('m.expenses.search', 'Search')} />
      <select bind:value={fCategory} aria-label={t('m.expenses.category', 'Category')}>
        <option value="">{t('m.expenses.anyCategory', 'All categories')}</option>
        {#each ov.categories as c (c)}<option value={c}>{c}</option>{/each}
      </select>
      <select bind:value={fPayer} aria-label={t('m.expenses.payer', 'Paid by')}>
        <option value="">{t('m.expenses.anyPayer', 'Anyone')}</option>
        {#each ov.users as u (u.id)}<option value={u.id}>{u.name}</option>{/each}
      </select>
    </div>
    {#if items.length === 0}
      <Empty text={t('m.expenses.none', 'No expenses yet')} />
    {:else}
      <ul class="plain">
        {#each items as e (e.id)}
          <li>
            <span data-value>{day(e.date)}</span> <span data-user>{e.description}</span>
            {#if e.category}<span data-user class="cat">{e.category}</span>{/if}
            <span data-value>{money(e.amount)}</span>
            <span class="meta">{t('m.expenses.paidBy', 'paid by')} <span data-user>{name(e.payer)}</span></span>
            {#if canEdit && e.canEdit}
              <span data-edit>
                <Button size="sm" variant="ghost" onclick={() => startEdit(e)}>{t('m.expenses.edit', 'Edit')}</Button>
                <ConfirmButton label={t('m.expenses.delete', 'Delete')} size="sm" onconfirm={() => removeExpense(e.id)} />
              </span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {:else if !error}
    <p>{t('m.expenses.loading', 'Loading')}</p>
  {/if}
  <Button onclick={() => close()}>{t('m.expenses.close', 'Close')}</Button>
</section>

<style>
  .plain { margin: 0; padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 0.25em 0.75em; align-items: center; padding: 0.2em 0; }
  .pos { color: var(--db-ok, inherit); }
  .neg { color: var(--db-danger, inherit); }
  .months { display: flex; flex-wrap: wrap; gap: 1.5em; }
  form { display: flex; flex-direction: column; gap: 0.5em; margin: 1em 0; max-width: 24rem; }
  label { display: flex; flex-direction: column; gap: 0.2em; }
  label.inline { flex-direction: row; align-items: center; }
  .row { display: flex; gap: 0.5em; align-items: center; }
  .filters { display: flex; flex-wrap: wrap; gap: 0.5em; margin-bottom: 0.5em; }
  .meta { color: var(--db-muted, #4a5260); }
  input, select { min-height: 2.25rem; }
  @media (pointer: coarse) { input, select { min-height: 44px; } }
</style>
