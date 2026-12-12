<script lang="ts">
  // Detail pane: the same grid, larger, with a search over labels and addresses. Viewing only; no edit controls here.
  import type { DetailProps } from '@dash/contract';
  import type { Settings } from '../manifest.js';
  import { Empty } from '@dash/ui';
  import LinkGrid from './LinkGrid.svelte';

  let { settings, t }: DetailProps<unknown, Settings> = $props();

  let query = $state('');

  const all = $derived(settings?.links ?? []);
  const needle = $derived(query.trim().toLowerCase());
  const shown = $derived(
    needle === ''
      ? all
      : all.filter((l) => l.label.toLowerCase().includes(needle) || l.url.toLowerCase().includes(needle)),
  );
</script>

<section class="detail">
  <label class="search">
    {t('m.links.search', 'Search links')}
    <input type="search" bind:value={query} maxlength="80" autocomplete="off" />
  </label>
  {#if all.length === 0}
    <Empty text={t('m.links.none', 'No links yet.')} />
  {:else if shown.length === 0}
    <Empty text={t('m.links.noMatch', 'No links match.')} />
  {:else}
    <LinkGrid links={shown} layout="grid" large />
  {/if}
</section>

<style>
  .detail {
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg, inherit);
  }
  .search {
    display: grid;
    gap: 0.25rem;
  }
  input {
    font: inherit;
    padding: 0.4rem 0.6rem;
    border-radius: var(--db-radius, 8px);
    border: var(--db-border, 1px solid #c9ced6);
    color: inherit;
    background: transparent;
    max-width: 24rem;
  }
</style>
