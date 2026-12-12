<script lang="ts">
  import type { Translate } from '@dash/contract';
  import { ChecklistRow, UserChip } from '@dash/ui';
  import type { BasketGroup, BasketRow } from '../server/snapshot.js';
  import { AISLES, aisleOf, qtyText, type Grouping } from './store.svelte.js';

  type Props = {
    rows: BasketRow[];
    groups: BasketGroup[];
    grouping: Grouping;
    t: Translate;
    locale: string;
    editable: boolean;
    users: ReadonlyArray<{ id: string; name: string }>;
    ontoggle: (row: BasketRow, done: boolean) => void;
    onremove: (manualId: string) => void;
    onanyway?: (row: BasketRow, on: boolean) => void;
  };
  let { rows, groups, grouping, t, locale, editable, users, ontoggle, onremove, onanyway }: Props = $props();

  let showDone = $state(false);
  let showHome = $state(false);

  const open = $derived(rows.filter((r) => !r.done && !r.atHome));
  const home = $derived(rows.filter((r) => !r.done && r.atHome));
  const done = $derived(rows.filter((r) => r.done));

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

  /** [heading key, heading, rows]; a row listed under several recipes keeps one tick (same row key). */
  const sections = $derived.by((): Array<{ id: string; title: string; rows: BasketRow[] }> => {
    if (grouping === 'aisle') {
      return AISLES.map((a) => ({ id: a, title: aisleLabel(a), rows: open.filter((r) => aisleOf(r.category) === a) })).filter((s) => s.rows.length > 0);
    }
    const out = groups
      .filter((g) => g.on)
      .map((g) => ({ id: g.id, title: g.title, rows: open.filter((r) => r.sources.some((s) => s.groupId === g.id)) }))
      .filter((s) => s.rows.length > 0);
    const loose = open.filter((r) => r.sources.length === 0);
    if (loose.length > 0) out.push({ id: '_other', title: t('module.basket.manual', 'Added by hand'), rows: loose });
    return out;
  });

  const nameOf = (id: string): string => users.find((u) => u.id === id)?.name ?? '';
  const haveText = (r: BasketRow): string => {
    if (!r.have) return '';
    return r.have.qty === null ? t('module.basket.haveSome', 'have some at home') : t('module.basket.have', 'have {qty}', { qty: qtyText({ ...r.have, qtyMax: null }, locale) });
  };
  const meta = (r: BasketRow): string => [r.sources.map((s) => s.title).join(', '), haveText(r)].filter(Boolean).join(' · ');
  const label = (r: BasketRow): string => [qtyText(r, locale), r.name].filter(Boolean).join(' ');
</script>

{#snippet row(r: BasketRow)}
  <ChecklistRow checked={r.done} label={label(r)} meta={meta(r)} disabled={!editable} ontoggle={() => ontoggle(r, !r.done)}>
    {#each r.createdBy as id (id)}
      {#if nameOf(id)}<UserChip {id} name={nameOf(id)} size="sm" />{/if}
    {/each}
    {#if editable && onanyway && (r.atHome || r.anyway)}
      <button type="button" class="anyway" data-edit aria-pressed={r.anyway} onclick={() => onanyway(r, !r.anyway)}>
        {r.anyway ? t('module.basket.anywayOff', 'Already at home') : t('module.basket.anyway', 'Buy anyway')}
      </button>
    {/if}
    {#if editable && r.manualId && r.sources.length === 0}
      <button type="button" class="rm" aria-label={t('module.basket.remove', 'Remove {name}', { name: r.name })} onclick={() => onremove(r.manualId!)}>×</button>
    {/if}
  </ChecklistRow>
{/snippet}

{#each sections as s (s.id)}
  <section class="group">
    <h3>{s.title}</h3>
    <ul>
      {#each s.rows as r (r.key)}
        <li>{@render row(r)}</li>
      {/each}
    </ul>
  </section>
{/each}

{#if home.length > 0}
  <section class="group home">
    <h3>
      <button type="button" class="fold" aria-expanded={showHome} onclick={() => (showHome = !showHome)}>
        {t('module.basket.atHome', 'At home ({n})', { n: home.length })}
      </button>
    </h3>
    {#if showHome}
      <ul>
        {#each home as r (r.key)}
          <li>{@render row(r)}</li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if rows.length === 0}
  <p class="empty">{t('module.basket.empty', 'Nothing to buy')}</p>
{/if}

{#if done.length > 0}
  <section class="group done">
    <h3>
      <button type="button" class="fold" aria-expanded={showDone} onclick={() => (showDone = !showDone)}>
        {t('module.basket.inBasket', 'In the basket ({n})', { n: done.length })}
      </button>
    </h3>
    {#if showDone}
      <ul>
        {#each done as r (r.key)}
          <li>{@render row(r)}</li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  h3 { margin: 0.8rem 0 0.2rem; font-size: 0.95em; text-transform: none; }
  .empty { color: var(--db-muted, #4a5260); padding: 1rem; text-align: center; }
  .fold { font: inherit; font-weight: 600; background: transparent; border: 0; color: var(--db-fg, #15181d); cursor: pointer; min-height: 44px; padding: 0; }
  .rm { font: inherit; min-width: 44px; min-height: 44px; background: transparent; border: 0; color: var(--db-muted, #4a5260); cursor: pointer; }
  .anyway { font: inherit; font-size: 0.9em; min-height: 44px; padding: 0 0.7rem; background: transparent; color: var(--db-fg, #15181d); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); cursor: pointer; }
  .fold:focus-visible, .rm:focus-visible, .anyway:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
</style>
