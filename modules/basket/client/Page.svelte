<script lang="ts">
  import { tick } from 'svelte';
  import type { PageProps } from '@dash/contract';
  import { Button, RangePicker, type RangePreset } from '@dash/ui';
  import AddItem from './AddItem.svelte';
  import RecipeStrip from './RecipeStrip.svelte';
  import Rows from './Rows.svelte';
  import { BasketStore, tickedCount, type BasketSnapshot, type Grouping } from './store.svelte.js';

  let { data, level, api, t, locale, timeZone, users, call }: PageProps<BasketSnapshot> = $props();

  const store = new BasketStore(() => api, () => timeZone, () => call);
  const view = $derived(store.view);
  const editable = $derived(level === 'edit');
  const ticked = $derived(tickedCount(view));

  let grouping = $state<Grouping>('aisle');
  let confirming = $state(false);
  let bar = $state<HTMLElement>();

  /** Swapping the button for the confirm group would drop keyboard focus: put it on the new control. */
  async function ask(on: boolean): Promise<void> {
    confirming = on;
    await tick();
    bar?.querySelector<HTMLElement>(on ? '.confirm button' : '[data-newtrip]')?.focus();
  }

  // First load, and again whenever the household change marker moves (somebody ticked, planned or added).
  $effect(() => {
    void data;
    void store.refresh();
  });

  function onrange(preset: RangePreset, custom?: { from: string; to: string }): void {
    if (preset !== 'custom') return void store.setTrip(preset);
    const range = custom ?? (view ? { from: view.trip.fromDate, to: view.trip.toDate } : undefined);
    if (range && range.from && range.to && range.from <= range.to) void store.setTrip('custom', range);
  }

  async function newTrip(): Promise<void> {
    void ask(false);
    await store.newTrip();
  }
</script>

<section class="page">
  <header>
    <h2>{t('module.basket.title', 'Basket')}</h2>
    {#if view}
      <RangePicker
        value={view.trip.preset as RangePreset}
        custom={view.trip.preset === 'custom' ? { from: view.trip.fromDate, to: view.trip.toDate } : undefined}
        onchange={onrange}
      />
    {/if}
    <div class="bar" bind:this={bar}>
      <div class="seg" role="group" aria-label={t('module.basket.grouping', 'Grouping')}>
        <button type="button" aria-pressed={grouping === 'aisle'} onclick={() => (grouping = 'aisle')}>{t('module.basket.byAisle', 'By aisle')}</button>
        <button type="button" aria-pressed={grouping === 'recipe'} onclick={() => (grouping = 'recipe')}>{t('module.basket.byRecipe', 'By recipe')}</button>
      </div>
      {#if editable}
        {#if confirming}
          <span class="confirm" role="group" aria-label={t('module.basket.newTrip', 'New trip')}>
            <span>{t('module.basket.newTripAsk', 'Clear ticks and start a new trip?')}</span>
            <Button variant="danger" onclick={() => void newTrip()} data-edit>{t('module.basket.newTripYes', 'Yes, new trip')}</Button>
            <Button onclick={() => void ask(false)}>{t('module.basket.cancel', 'Cancel')}</Button>
          </span>
        {:else}
          <Button onclick={() => void ask(true)} data-edit data-newtrip>{t('module.basket.newTrip', 'New trip')}</Button>
        {/if}
        {#if ticked > 0 && !confirming}
          <Button onclick={() => void store.putTickedIntoPantry()} data-edit data-putpantry>{t('module.basket.putPantry', 'Put ticked into pantry ({n})', { n: ticked })}</Button>
        {/if}
      {/if}
    </div>
  </header>

  {#if view && view.failed.length > 0}
    <p class="notice" role="status">{t('module.basket.partial', 'Some sources could not be loaded')}</p>
  {/if}
  {#if view && view.pantryFailed}
    <p class="notice" role="status">{t('module.basket.pantryFailed', 'The pantry could not be loaded; nothing was taken off for what you have at home.')}</p>
  {/if}
  {#if store.failure}
    <p class="notice" role="alert">
      {store.failure === 'load'
        ? t('module.basket.loadFailed', 'Could not load the basket.')
        : store.failure === 'invalid'
          ? t('module.basket.invalid', 'That is not allowed.')
          : store.failure === 'pantry'
            ? t('module.basket.pantryDenied', 'You cannot change the pantry, so nothing was put there and your ticks stay.')
            : t('module.basket.failed', 'Could not save.')}
    </p>
  {/if}

  {#if view}
    <RecipeStrip groups={view.groups} {t} {locale} {editable} ontoggle={(id, on) => void store.toggleGroup(id, on)} />
    {#if editable}<AddItem {t} onadd={(item) => store.addItem(item)} />{/if}
    <Rows
      rows={view.rows}
      groups={view.groups}
      {grouping}
      {t}
      {locale}
      {editable}
      {users}
      ontoggle={(row, done) => void store.toggleRow(row, done)}
      onremove={(id) => void store.removeItem(id)}
      onanyway={(row, on) => void store.setAnyway(row, on)}
    />
  {:else}
    <p class="loading">{t('module.basket.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .page { display: flex; flex-direction: column; gap: 0.7rem; max-width: 48rem; }
  h2 { margin: 0; }
  header { display: flex; flex-direction: column; gap: 0.5rem; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
  .seg { display: inline-flex; }
  .seg button, .page :global(.btn) {
    font: inherit; min-height: 44px; padding: 0 0.9rem; cursor: pointer; color: var(--db-fg, #15181d); background: transparent;
    border: var(--db-border, 1px solid #c9ced6);
  }
  .seg button:first-child { border-radius: var(--db-radius, 8px) 0 0 var(--db-radius, 8px); }
  .seg button:last-child { border-radius: 0 var(--db-radius, 8px) var(--db-radius, 8px) 0; }
  .seg button[aria-pressed='true'] { background: var(--db-surface-2, #eef0f4); border: 2px solid var(--db-accent); font-weight: 600; }
  .seg button:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .confirm { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
  .notice { margin: 0; padding: 0.5rem 0.8rem; border: 2px solid var(--db-warn, var(--db-accent)); border-radius: var(--db-radius, 8px); }
  .loading { color: var(--db-muted, #4a5260); }
</style>
