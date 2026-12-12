<script lang="ts">
  // Recipe cards with search and a tag filter. The server does the filtering (`GET /recipes?q=&tags=`).
  import { onMount } from 'svelte';
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Button, Empty, TagChip, TagPicker } from '@dash/ui';
  import { totalMin, uiTags, type ApiTag, type RecipeCard } from './store.svelte.js';

  type Props = {
    api: ModuleApi;
    t: Translate;
    tags: ApiTag[];
    canEdit: boolean;
    onopen: (id: string) => void;
    onnew: () => void;
    onimport: () => void;
  };
  let { api, t, tags, canEdit, onopen, onnew, onimport }: Props = $props();

  let q = $state('');
  let selected = $state<string[]>([]);
  let cards = $state<RecipeCard[] | null>(null);
  let failed = $state(false);
  let seq = 0;
  const all = $derived(uiTags(tags));

  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Typing waits for a pause; a tag change loads at once. */
  function later(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void load(), 250);
  }
  async function load(): Promise<void> {
    const mine = ++seq;
    const query: Record<string, string> = {};
    if (q.trim() !== '') query['q'] = q.trim();
    if (selected.length > 0) query['tags'] = selected.join(',');
    try {
      const result = await api.get<RecipeCard[]>('/recipes', query);
      if (mine !== seq) return;
      cards = result;
      failed = false;
    } catch {
      if (mine === seq) failed = true;
    }
  }
  onMount(() => {
    void load();
    return () => clearTimeout(timer);
  });
</script>

<div class="bar">
  <input type="search" bind:value={q} oninput={later} placeholder={t('module.recipes.search', 'Search recipes')} aria-label={t('module.recipes.search', 'Search recipes')} />
  {#if canEdit}
    <Button variant="primary" data-edit onclick={onnew}>{t('module.recipes.new', '+ New')}</Button>
    <Button data-edit onclick={onimport}>{t('module.recipes.import', 'Import from URL')}</Button>
  {/if}
</div>
{#if all.length > 0}
  <TagPicker tags={all} {selected} mode="filter" onchange={(ids) => { selected = ids; clearTimeout(timer); void load(); }} />
{/if}

{#if failed}
  <p role="alert">{t('module.recipes.loadFailed', 'Could not load recipes.')}</p>
{/if}
{#if cards === null}
  {#if !failed}<Empty text={t('module.recipes.loading', 'Loading')} />{/if}
{:else if cards.length === 0}
  <Empty text={t('module.recipes.none', 'No recipes found.')} />
{:else}
  <ul class="grid">
    {#each cards as c (c.id)}
      {@const time = totalMin(c)}
      <li class="card">
        <button type="button" class="open" onclick={() => onopen(c.id)}>
          {#if c.imageUrl}<img src={c.imageUrl} alt="" loading="lazy" />{:else}<span class="ph" aria-hidden="true"></span>{/if}
          <span class="title" data-user>{c.title}</span>
          {#if time !== null}<span class="time" data-value>{t('module.recipes.minutes', '{n} min', { n: time })}</span>{/if}
        </button>
        <span class="chips">
          {#each all.filter((x) => c.tagIds.includes(x.id)) as tag (tag.id)}<TagChip name={tag.name} color={tag.color} />{/each}
        </span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .bar { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.6rem; }
  input { flex: 1 1 12rem; font: inherit; padding: 0.4rem 0.7rem; min-height: 44px; border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface, #fff); color: var(--db-fg, #15181d); }
  input:focus-visible, .open:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .grid { list-style: none; margin: 0.8rem 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); gap: 0.8rem; }
  .card { display: grid; gap: 0.3rem; align-content: start; border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); overflow: hidden; background: var(--db-surface, #fff); }
  .open { display: grid; gap: 0.25rem; padding: 0; font: inherit; text-align: start; background: transparent; border: 0; color: var(--db-fg, #15181d); cursor: pointer; min-height: 44px; }
  .open img, .ph { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; background: var(--db-surface-2, #eef0f4); }
  .title { font-weight: 600; padding-inline: 0.6rem; overflow-wrap: anywhere; }
  .time { padding-inline: 0.6rem; color: var(--db-muted, #4a5260); font-size: 0.85em; }
  .chips { display: flex; flex-wrap: wrap; gap: 0.3rem; padding: 0 0.6rem 0.6rem; }
</style>
