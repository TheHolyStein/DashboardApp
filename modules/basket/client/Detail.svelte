<script lang="ts">
  import type { DetailProps } from '@dash/contract';
  import { Button, InlineError } from '@dash/ui';
  import AddItem from './AddItem.svelte';
  import Rows from './Rows.svelte';
  import { BasketStore, type BasketSnapshot } from './store.svelte.js';

  let { data, level, isOwner, api, t, locale, timeZone, close }: DetailProps<BasketSnapshot> = $props();

  const store = new BasketStore(() => api, () => timeZone);
  const view = $derived(store.view);
  const editable = $derived(level === 'edit' && isOwner);

  $effect(() => {
    void data;
    void store.refresh();
  });
</script>

<section>
  <h2>{t('module.basket.title', 'Basket')}</h2>
  {#if view && view.failed.length > 0}
    <p role="status">{t('module.basket.partial', 'Some sources could not be loaded')}</p>
  {/if}
  {#if store.failure}<InlineError message={t('module.basket.failed', 'Could not save.')} onretry={() => store.retry()} />{/if}
  {#if editable}<AddItem {t} onadd={(item) => store.addItem(item)} />{/if}
  {#if view}
    <Rows
      rows={view.rows}
      groups={view.groups}
      grouping="aisle"
      {t}
      {locale}
      {editable}
      users={[]}
      ontoggle={(row, done) => void store.toggleRow(row, done)}
      onremove={(id) => void store.removeItem(id)}
    />
  {:else}
    <p>{t('module.basket.loading', 'Loading')}</p>
  {/if}
  <Button onclick={() => close()}>{t('module.basket.close', 'Close')}</Button>
</section>
