<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { Slot } from './store.svelte.js';

  type Snapshot = { today: Array<{ slot: Slot; title: string; recipeId: string }> };
  let { data, stale, t }: TileProps<Snapshot> = $props();

  const SLOT_LABEL: Record<Slot, [string, string]> = {
    breakfast: ['module.recipes.slot.breakfast', 'Breakfast'],
    lunch: ['module.recipes.slot.lunch', 'Lunch'],
    snack: ['module.recipes.slot.snack', 'Snack'],
    dinner: ['module.recipes.slot.dinner', 'Dinner'],
  };
</script>

<section class:stale>
  <h3>{t('module.recipes.planned', 'Planned today')}</h3>
  {#if !data}
    <p>{t('module.recipes.loading', 'Loading')}</p>
  {:else if data.today.length === 0}
    <p>{t('module.recipes.nothing', 'Nothing planned today')}</p>
  {:else}
    <ul>
      {#each data.today as m (m.recipeId + m.slot)}
        <li><span class="slot">{t(SLOT_LABEL[m.slot][0], SLOT_LABEL[m.slot][1])}</span> <span data-user>{m.title}</span></li>
      {/each}
    </ul>
  {/if}
  <a class="open" href="?p=recipes&pp.view=plan">{t('module.recipes.open', 'Open recipes')}</a>
</section>

<style>
  section { display: grid; gap: 0.35rem; align-content: start; }
  h3, p { margin: 0; }
  ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 0.25rem; }
  .slot { color: var(--db-muted, #4a5260); font-size: 0.85em; }
  .open { color: var(--db-fg, #15181d); display: inline-flex; align-items: center; min-height: 44px; }
  .open:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
</style>
