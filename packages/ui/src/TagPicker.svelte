<script lang="ts">
  import { useT } from './context.js';
  import TagChip from './TagChip.svelte';
  import type { Tag } from './tag.js';

  type Props = {
    tags: Tag[];
    selected: string[];
    mode: 'pick' | 'filter';
    oncreate?: (name: string) => void;
    onchange: (ids: string[]) => void;
  };
  let { tags, selected, mode, oncreate, onchange }: Props = $props();
  const t = useT();
  let draft = $state('');

  function toggle(id: string): void {
    onchange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  }
  function create(e: KeyboardEvent): void {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const name = draft.trim();
    if (!name || !oncreate) return;
    oncreate(name);
    draft = '';
  }
</script>

<div class="picker" role="group" aria-label={mode === 'filter' ? t('ui.tags.filter', 'Filter by tag') : t('ui.tags.pick', 'Tags')}>
  {#each tags as tag (tag.id)}
    <TagChip name={tag.name} color={tag.color} selected={selected.includes(tag.id)} onclick={() => toggle(tag.id)} />
  {/each}
  {#if oncreate}
    <input class="new" type="text" bind:value={draft} onkeydown={create} placeholder={t('ui.tags.new', 'New tag')} aria-label={t('ui.tags.new', 'New tag')} maxlength="40" />
  {/if}
</div>

<style>
  .picker { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
  .new {
    font: inherit; padding: 0.2rem 0.6rem; border-radius: 999px; border: var(--db-border, 1px solid #c9ced6);
    background: var(--db-surface, #fff); color: var(--db-fg, #15181d); min-width: 8rem;
  }
  .new:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  @media (pointer: coarse), (max-width: 600px) { .new { min-height: 44px; } }
</style>
