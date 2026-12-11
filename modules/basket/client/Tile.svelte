<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import { countOpen, type BasketView } from './store.svelte.js';

  let { data, stale, t, locale }: TileProps<BasketView> = $props();

  const open = $derived(countOpen(data));
  const names = $derived((data?.rows ?? []).filter((r) => !r.done).slice(0, 3).map((r) => r.name));
</script>

<section class:stale>
  <h3>{t('module.basket.title', 'Basket')}</h3>
  {#if data}
    <p class="count"><span data-value>{new Intl.NumberFormat(locale).format(open)}</span> {t('module.basket.open', 'to buy')}</p>
    {#if names.length > 0}<p class="names" data-user>{names.join(', ')}</p>{/if}
  {:else}
    <p>{t('module.basket.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  h3, p { margin: 0; }
  .count { font-size: 1.3em; }
  .names { color: var(--db-muted, #4a5260); font-size: 0.9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
