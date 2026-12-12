<script lang="ts">
  import type { Translate } from '@dash/contract';
  import { Button } from '@dash/ui';
  import type { PantryItem } from './store.svelte.js';

  type Patch = { name: string; qty: number | null; unit: string | null; bestBefore: string | null };
  type Props = { item: PantryItem; t: Translate; onsave: (patch: Patch) => Promise<boolean>; oncancel: () => void };
  let { item, t, onsave, oncancel }: Props = $props();

  // The form starts from the item as it was when editing began; later pushes must not overwrite typing.
  /* svelte-ignore state_referenced_locally */
  let name = $state(item.name);
  /* svelte-ignore state_referenced_locally */
  let qty = $state(item.qty === null ? '' : String(item.qty));
  /* svelte-ignore state_referenced_locally */
  let unit = $state(item.unit ?? '');
  /* svelte-ignore state_referenced_locally */
  let bestBefore = $state(item.bestBefore ?? '');
  let busy = $state(false);
  let failed = $state(false);

  async function save(e: Event): Promise<void> {
    e.preventDefault();
    const n = name.trim();
    if (!n || busy) return;
    const q = qty.trim() === '' ? null : Number(qty.replace(',', '.'));
    if (q !== null && (!Number.isFinite(q) || q < 0)) {
      failed = true;
      return;
    }
    busy = true;
    failed = false;
    try {
      if (!(await onsave({ name: n, qty: q, unit: unit.trim() || null, bestBefore: bestBefore || null }))) failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<form class="edit" onsubmit={save} aria-label={t('module.pantry.edit', 'Edit {name}', { name: item.name })}>
  <input class="name" bind:value={name} maxlength="120" aria-label={t('module.pantry.name', 'Name')} data-edit />
  <input class="qty" bind:value={qty} inputmode="decimal" aria-label={t('module.pantry.qty', 'Quantity')} data-edit />
  <input class="unit" bind:value={unit} maxlength="32" aria-label={t('module.pantry.unit', 'Unit')} data-edit />
  <input class="date" type="date" bind:value={bestBefore} aria-label={t('module.pantry.bestBefore', 'Best before')} data-edit />
  <Button type="submit" variant="primary" {busy} data-edit>{t('module.pantry.save', 'Save')}</Button>
  <Button onclick={oncancel}>{t('module.pantry.cancel', 'Cancel')}</Button>
</form>
{#if failed}<p role="alert">{t('module.pantry.failed', 'Could not save.')}</p>{/if}

<style>
  .edit { display: flex; flex-wrap: wrap; gap: 0.4rem; padding: 0.3rem 0; }
  input {
    font: inherit; padding: 0.45rem 0.6rem; border-radius: var(--db-radius, 8px); min-width: 0; min-height: 44px;
    border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface, #fff); color: var(--db-fg, #15181d);
  }
  .name { flex: 1 1 10rem; }
  .qty { flex: 0 1 5rem; }
  .unit { flex: 0 1 5rem; }
  .date { flex: 0 1 10rem; }
  input:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .edit :global(.btn) { min-height: 44px; }
</style>
