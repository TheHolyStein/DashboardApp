<script lang="ts">
  import { Button } from '@dash/ui';
  import { parseIngredient } from '@dash/module-kit/food';
  import type { Translate } from '@dash/contract';

  type Props = { t: Translate; onadd: (item: { name: string; qty: number | null; unit: string | null; bestBefore: string | null }) => Promise<boolean> };
  let { t, onadd }: Props = $props();

  let text = $state('');
  let bestBefore = $state('');
  let busy = $state(false);
  let failed = $state(false);

  async function submit(e: Event): Promise<void> {
    e.preventDefault();
    const line = text.trim();
    if (!line || busy) return;
    const p = parseIngredient(line);
    busy = true;
    failed = false;
    try {
      if (await onadd({ name: p.name || line, qty: p.qty, unit: p.unit, bestBefore: bestBefore || null })) {
        text = '';
        bestBefore = '';
      } else failed = true; // keep what was typed
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<form class="add" onsubmit={submit}>
  <input
    class="line"
    bind:value={text}
    maxlength="120"
    aria-label={t('module.pantry.addLabel', 'Add item')}
    placeholder={t('module.pantry.addPlaceholder', 'Add item, e.g. 500 g flour')}
    data-edit
  />
  <input class="date" type="date" bind:value={bestBefore} aria-label={t('module.pantry.bestBefore', 'Best before')} data-edit />
  <Button type="submit" variant="primary" {busy} data-edit>{t('module.pantry.add', 'Add')}</Button>
</form>
{#if failed}<p class="err" role="alert">{t('module.pantry.addFailed', 'Could not add item')}</p>{/if}

<style>
  .err { margin: 0.3rem 0 0; }
  .add { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  input {
    font: inherit; padding: 0.45rem 0.7rem; border-radius: var(--db-radius, 8px); min-width: 0;
    border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface, #fff); color: var(--db-fg, #15181d); min-height: 44px;
  }
  .line { flex: 1 1 12rem; }
  .date { flex: 0 1 10rem; }
  input:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .add :global(.btn) { min-height: 44px; }
</style>
