<script lang="ts">
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Button, Field } from '@dash/ui';
  import type { ImportResult } from './store.svelte.js';

  type Props = { api: ModuleApi; t: Translate; ondone: (result: ImportResult) => void; oncancel: () => void };
  let { api, t, ondone, oncancel }: Props = $props();

  let url = $state('');
  let busy = $state(false);
  let error = $state('');

  async function submit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const target = url.trim();
    if (target === '' || busy) return;
    busy = true;
    error = '';
    try {
      ondone(await api.post<ImportResult>('/import', { url: target }));
    } catch {
      error = t('module.recipes.importFailed', 'Could not import that page. Check the address, or enter the recipe by hand.');
    } finally {
      busy = false;
    }
  }
</script>

<form class="import" aria-label={t('module.recipes.import', 'Import from URL')} onsubmit={submit}>
  <Field label={t('module.recipes.url', 'Recipe address')} {error}>
    {#snippet children({ describedBy, invalid })}
      <input type="url" bind:value={url} required aria-describedby={describedBy} aria-invalid={invalid} placeholder="https://" />
    {/snippet}
  </Field>
  <div class="row">
    <Button type="submit" variant="primary" {busy} data-edit>{t('module.recipes.fetch', 'Import')}</Button>
    <Button onclick={oncancel}>{t('module.recipes.cancel', 'Cancel')}</Button>
  </div>
</form>

<style>
  .import { border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); padding: 0.8rem; margin-bottom: 0.8rem; background: var(--db-surface, #fff); }
  input { font: inherit; min-height: 44px; padding: 0.4rem 0.7rem; border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface, #fff); color: var(--db-fg, #15181d); }
  input:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .row { display: flex; gap: 0.5rem; }
</style>
