<script lang="ts">
  import { Button } from '@dash/ui';
  import { parseIngredient } from '@dash/module-kit/food';
  import type { Translate } from '@dash/contract';

  type Props = { t: Translate; onadd: (item: { name: string; qty: number | null; unit: string | null }) => Promise<boolean> };
  let { t, onadd }: Props = $props();

  let text = $state('');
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
      if (await onadd({ name: p.name || line, qty: p.qty, unit: p.unit })) text = '';
      else failed = true; // keep what was typed
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<form class="add" onsubmit={submit}>
  <input
    bind:value={text}
    maxlength="120"
    aria-label={t('module.basket.addLabel', 'Add item')}
    placeholder={t('module.basket.addPlaceholder', 'Add item, e.g. 2 kg potatoes')}
    data-edit
  />
  <Button type="submit" variant="primary" {busy} data-edit>{t('module.basket.add', 'Add')}</Button>
</form>
{#if failed}<p class="err" role="alert">{t('module.basket.addFailed', 'Could not add item')}</p>{/if}

<style>
  .err { margin: 0.3rem 0 0; }
  .add { display: flex; gap: 0.4rem; }
  input {
    flex: 1; min-width: 0; font: inherit; padding: 0.45rem 0.7rem; border-radius: var(--db-radius, 8px);
    border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface, #fff); color: var(--db-fg, #15181d); min-height: 44px;
  }
  input:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .add :global(.btn) { min-height: 44px; }
</style>
