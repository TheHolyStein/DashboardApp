<script lang="ts">
  import type { Translate } from '@dash/contract';
  import type { BasketGroup } from '../server/snapshot.js';
  import { qtyText } from './store.svelte.js';

  type Props = {
    groups: BasketGroup[];
    t: Translate;
    locale: string;
    editable: boolean;
    ontoggle: (id: string, on: boolean) => void;
  };
  let { groups, t, locale, editable, ontoggle }: Props = $props();

  let open = $state<string | null>(null);
  const openGroup = $derived(groups.find((g) => g.id === open));

  // A plan date is a calendar day: format it in UTC so the zone never shifts it.
  const day = (date: string): string => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
</script>

{#if groups.length > 0}
  <section class="strip" aria-label={t('module.basket.recipes', 'Recipes this trip')}>
    <ul>
      {#each groups as g (g.id)}
        <li class="chip" class:off={!g.on}>
          <span class="box">
            <input
              type="checkbox"
              checked={g.on}
              disabled={!editable}
              aria-label={t('module.basket.include', 'Include {title}', { title: g.title })}
              onchange={(e) => ontoggle(g.id, e.currentTarget.checked)}
            />
          </span>
          <button type="button" aria-expanded={open === g.id} onclick={() => (open = open === g.id ? null : g.id)}>
            <span data-user>{g.title}</span> <span class="day" data-value>{day(g.date)}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if openGroup}
      <ul class="needs" aria-label={t('module.basket.ingredients', 'Ingredients of {title}', { title: openGroup.title })}>
        {#each openGroup.needs as n (n.key)}
          <li><span data-value>{qtyText(n, locale)}</span> <span data-user>{n.name}</span></li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<style>
  .strip ul { list-style: none; margin: 0; padding: 0; }
  .strip > ul { display: flex; flex-wrap: nowrap; gap: 0.4rem; overflow-x: auto; padding-block: 0.2rem; }
  .chip {
    display: inline-flex; align-items: center; flex: none; border-radius: var(--db-radius, 8px);
    border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface-2, #eef0f4);
  }
  .chip.off { background: transparent; border-style: dashed; }
  .chip.off button { text-decoration: line-through; color: var(--db-muted, #4a5260); }
  .box { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; flex: none; }
  input { width: 1.25rem; height: 1.25rem; margin: 0; accent-color: var(--db-accent); cursor: pointer; }
  button {
    font: inherit; color: var(--db-fg, #15181d); background: transparent; border: 0; cursor: pointer;
    min-height: 44px; padding: 0 0.7rem 0 0.1rem; text-align: start;
  }
  .day { color: var(--db-muted, #4a5260); font-size: 0.85em; }
  input:focus-visible, button:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .needs { padding: 0.4rem 0.2rem 0; }
  .needs li { padding: 0.15rem 0; }
</style>
