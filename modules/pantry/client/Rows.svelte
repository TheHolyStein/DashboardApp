<script lang="ts">
  import type { Translate } from '@dash/contract';
  import { ConfirmButton, UserChip } from '@dash/ui';
  import EditRow from './EditRow.svelte';
  import { AISLES, aisleOf, qtyText, stepOf, type PantryItem } from './store.svelte.js';

  type Props = {
    items: PantryItem[];
    t: Translate;
    locale: string;
    editable: boolean;
    users: ReadonlyArray<{ id: string; name: string }>;
    onadjust: (item: PantryItem, delta: number) => void;
    onedit: (id: string, patch: { name: string; qty: number | null; unit: string | null; bestBefore: string | null }) => Promise<boolean>;
    onremove: (id: string) => void;
  };
  let { items, t, locale, editable, users, onadjust, onedit, onremove }: Props = $props();

  let editing = $state<string | null>(null);

  const aisleLabel = (a: string): string =>
    ({
      produce: t('module.basket.aisle.produce', 'Produce'),
      bakery: t('module.basket.aisle.bakery', 'Bakery'),
      dairy: t('module.basket.aisle.dairy', 'Dairy'),
      meat: t('module.basket.aisle.meat', 'Meat and fish'),
      frozen: t('module.basket.aisle.frozen', 'Frozen'),
      pantry: t('module.basket.aisle.pantry', 'Pantry'),
      spices: t('module.basket.aisle.spices', 'Spices'),
      drinks: t('module.basket.aisle.drinks', 'Drinks'),
      other: t('module.basket.aisle.other', 'Other'),
    })[a] ?? a;

  const sections = $derived(
    AISLES.map((a) => ({ id: a, title: aisleLabel(a), items: items.filter((i) => aisleOf(i.category) === a) })).filter((s) => s.items.length > 0),
  );
  const nameOf = (id: string | null): string => users.find((u) => u.id === id)?.name ?? '';
</script>

{#each sections as s (s.id)}
  <section class="group">
    <h3>{s.title}</h3>
    <ul>
      {#each s.items as i (i.id)}
        <li data-item={i.id} class:expired={i.expired}>
          {#if editing === i.id}
            <EditRow
              item={i}
              {t}
              onsave={async (patch) => {
                const ok = await onedit(i.id, patch);
                if (ok) editing = null;
                return ok;
              }}
              oncancel={() => (editing = null)}
            />
          {:else}
            <div class="row">
              <span class="text">
                <span class="label">{[qtyText(i, locale), i.name].filter(Boolean).join(' ')}</span>
                {#if i.bestBefore}
                  <span class="meta">
                    {i.expired
                      ? t('module.pantry.expired', 'Past best-before {date}', { date: i.bestBefore })
                      : t('module.pantry.until', 'Best before {date}', { date: i.bestBefore })}
                  </span>
                {/if}
              </span>
              {#if nameOf(i.updatedBy)}<UserChip id={i.updatedBy ?? ''} name={nameOf(i.updatedBy)} size="sm" />{/if}
              {#if editable}
                <span class="btns">
                  <button type="button" class="b" data-edit aria-label={t('module.pantry.less', 'Less {name}', { name: i.name })} onclick={() => onadjust(i, -stepOf(i.unit))}>−</button>
                  <button type="button" class="b" data-edit aria-label={t('module.pantry.more', 'More {name}', { name: i.name })} onclick={() => onadjust(i, stepOf(i.unit))}>+</button>
                  <button type="button" class="b txt" data-edit aria-label={t('module.pantry.edit', 'Edit {name}', { name: i.name })} onclick={() => (editing = i.id)}>{t('module.pantry.editShort', 'Edit')}</button>
                  <ConfirmButton size="icon" data-edit label="×" ariaLabel={t('module.pantry.remove', 'Remove {name}', { name: i.name })} onconfirm={() => onremove(i.id)} />
                </span>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/each}

{#if items.length === 0}
  <p class="empty">{t('module.pantry.empty', 'Nothing at home yet')}</p>
{/if}

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  h3 { margin: 0.8rem 0 0.2rem; font-size: 0.95em; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem 0.4rem; min-height: 44px; border-bottom: 1px solid var(--db-border-color, transparent); }
  .text { flex: 1 1 8rem; min-width: 0; display: flex; flex-direction: column; padding: 0.3rem 0; }
  .label { overflow-wrap: anywhere; }
  .meta { font-size: 0.85em; color: var(--db-muted, #4a5260); }
  .expired .meta { color: var(--db-danger, #9b1c1c); font-weight: 600; }
  .btns { display: inline-flex; margin-inline-start: auto; }
  .b {
    font: inherit; min-width: 44px; min-height: 44px; padding: 0 0.4rem; background: transparent; border: 0; cursor: pointer; color: var(--db-fg, #15181d);
  }
  .txt { font-size: 0.9em; text-decoration: underline; }
  .b:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .empty { color: var(--db-muted, #4a5260); padding: 1rem; text-align: center; }
</style>
