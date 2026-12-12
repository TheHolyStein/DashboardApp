<script lang="ts">
  import type { PageProps } from '@dash/contract';
  import AddItem from './AddItem.svelte';
  import Rows from './Rows.svelte';
  import { PantryStore, type PantrySnapshot } from './store.svelte.js';

  let { data, level, api, t, locale, timeZone, users }: PageProps<PantrySnapshot> = $props();

  const store = new PantryStore(() => api, () => timeZone);
  const view = $derived(store.view);
  const editable = $derived(level === 'edit');

  // First load, and again whenever the household change marker moves.
  $effect(() => {
    void data;
    void store.refresh();
  });
</script>

<section class="page">
  <h2>{t('module.pantry.title', 'Pantry')}</h2>
  {#if store.failure}
    <p class="notice" role="alert">
      {store.failure === 'load' ? t('module.pantry.loadFailed', 'Could not load the pantry.') : t('module.pantry.failed', 'Could not save.')}
    </p>
  {/if}
  {#if editable}<AddItem {t} onadd={(item) => store.add(item)} />{/if}
  {#if view}
    <Rows
      items={view.items}
      {t}
      {locale}
      {editable}
      {users}
      onadjust={(item, delta) => void store.adjust(item, delta)}
      onedit={(id, patch) => store.edit(id, patch)}
      onremove={(id) => void store.remove(id)}
    />
  {:else}
    <p class="loading">{t('module.pantry.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .page { display: flex; flex-direction: column; gap: 0.7rem; max-width: 48rem; }
  h2 { margin: 0; }
  .notice { margin: 0; padding: 0.5rem 0.8rem; border: 2px solid var(--db-warn, var(--db-accent)); border-radius: var(--db-radius, 8px); }
  .loading { color: var(--db-muted, #4a5260); }
</style>
