<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { PantrySnapshot } from './store.svelte.js';

  let { data, stale, t, locale }: TileProps<PantrySnapshot> = $props();
  const nf = $derived(new Intl.NumberFormat(locale));
</script>

<section class:stale>
  <h3>{t('module.pantry.title', 'Pantry')}</h3>
  {#if data}
    <p class="count"><span data-value>{nf.format(data.count)}</span> {t('module.pantry.items', 'items at home')}</p>
    {#if data.expired > 0}
      <p class="warn"><span data-value>{nf.format(data.expired)}</span> {t('module.pantry.pastDate', 'past best-before')}</p>
    {/if}
  {:else}
    <p>{t('module.pantry.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  h3, p { margin: 0; }
  .count { font-size: 1.3em; }
  .warn { color: var(--db-danger, #9b1c1c); font-weight: 600; }
</style>
