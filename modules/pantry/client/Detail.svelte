<script lang="ts">
  import type { DetailProps } from '@dash/contract';
  import { Button } from '@dash/ui';
  import AddItem from './AddItem.svelte';
  import Rows from './Rows.svelte';
  import { PantryStore, type PantrySnapshot } from './store.svelte.js';

  let { data, level, isOwner, api, t, locale, timeZone, close }: DetailProps<PantrySnapshot> = $props();

  const store = new PantryStore(() => api, () => timeZone);
  const view = $derived(store.view);
  const editable = $derived(level === 'edit' && isOwner);

  $effect(() => {
    void data;
    void store.refresh();
  });
</script>

<section>
  <h2>{t('module.pantry.title', 'Pantry')}</h2>
  {#if store.failure}<p role="alert">{t('module.pantry.failed', 'Could not save.')}</p>{/if}
  {#if editable}<AddItem {t} onadd={(item) => store.add(item)} />{/if}
  {#if view}
    <Rows
      items={view.items}
      {t}
      {locale}
      {editable}
      users={[]}
      onadjust={(item, delta) => void store.adjust(item, delta)}
      onedit={(id, patch) => store.edit(id, patch)}
      onremove={(id) => void store.remove(id)}
    />
  {:else}
    <p>{t('module.pantry.loading', 'Loading')}</p>
  {/if}
  <Button onclick={() => close()}>{t('module.pantry.close', 'Close')}</Button>
</section>
