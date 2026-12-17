<script lang="ts">
  import { Button, ConfirmButton } from '@dash/ui';
  import type { ColumnDto, Dir } from '../server/model.js';
  import { overLimit } from './format.js';
  import Card from './Card.svelte';
  import type { CardPatch } from './store.svelte.js';

  type Props = {
    column: ColumnDto;
    index: number;
    total: number;
    editable: boolean;
    managing: boolean;
    users: ReadonlyArray<{ id: string; name: string }>;
    today: string;
    t: (key: string, fallback: string, vars?: Record<string, string | number>) => string;
    locale: string;
    onmovecard: (id: string, dir: Dir) => void;
    onsavecard: (id: string, patch: CardPatch) => Promise<boolean>;
    onarchive: (id: string) => void;
    ondeletecard: (id: string) => void;
    onaddcard: (title: string) => Promise<boolean>;
    onupdate: (patch: { name?: string; wip?: number | null }) => Promise<boolean>;
    onmovecolumn: (dir: 'left' | 'right') => void;
    ondelete: () => void;
  };
  let { column, index, total, editable, managing, users, today, t, locale, onmovecard, onsavecard, onarchive, ondeletecard, onaddcard, onupdate, onmovecolumn, ondelete }: Props = $props();

  const last = $derived(index === total - 1);
  const over = $derived(overLimit(column));
  let newTitle = $state('');
  let name = $state('');
  let wip = $state<number | string | null>('');
  let seeded = $state('');

  // Re-seed the settings fields when the column changes underneath (another user, another board).
  $effect(() => {
    const key = `${column.id}|${column.name}|${column.wip}`;
    if (key !== seeded) {
      seeded = key;
      name = column.name;
      wip = column.wip;
    }
  });

  async function add(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const title = newTitle.trim();
    if (title && (await onaddcard(title))) newTitle = '';
  }
  async function saveSettings(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const n = name.trim();
    const raw = String(wip ?? '').trim();
    const w = raw === '' ? null : Number(raw);
    if (!n || (w !== null && !Number.isInteger(w))) return;
    await onupdate({ name: n, wip: w });
  }
</script>

<section class="col" class:over aria-labelledby={`kc-${column.id}`} data-column={column.id}>
  <header>
    <h3 id={`kc-${column.id}`} data-user>{column.name}</h3>
    <span class="count" data-value>{column.cards.length}{column.wip !== null ? ` / ${column.wip}` : ''}</span>
    {#if over}<span class="warn" role="status">{t('m.kanban.overLimit', 'Over the limit')}</span>{/if}
  </header>

  {#if editable && managing}
    <form class="settings" onsubmit={(e) => void saveSettings(e)} data-edit>
      <label>{t('m.kanban.columnName', 'Column name')}<input bind:value={name} maxlength="40" required /></label>
      <label>{t('m.kanban.wip', 'Card limit (empty = none)')}<input type="number" min="1" max="99" bind:value={wip} /></label>
      <div class="row">
        <Button type="submit" size="sm">{t('m.kanban.save', 'Save')}</Button>
        <button type="button" data-colmove="left" disabled={index === 0} onclick={() => onmovecolumn('left')} aria-label={t('m.kanban.colLeft', 'Move column left')}><span aria-hidden="true">←</span></button>
        <button type="button" data-colmove="right" disabled={last} onclick={() => onmovecolumn('right')} aria-label={t('m.kanban.colRight', 'Move column right')}><span aria-hidden="true">→</span></button>
        <ConfirmButton label={t('m.kanban.deleteColumn', 'Remove column')} confirmLabel={t('m.kanban.deleteColumnSure', 'Remove? Cards move left.')} size="sm" disabled={total <= 1} onconfirm={ondelete} />
      </div>
    </form>
  {/if}

  <div class="cards">
    {#each column.cards as card, row (card.id)}
      <Card
        {card} col={index} cols={total} {row} rows={column.cards.length} {last} {editable} {users} {today} {t} {locale}
        onmove={(dir) => onmovecard(card.id, dir)}
        onsave={(patch) => onsavecard(card.id, patch)}
        onarchive={() => onarchive(card.id)}
        ondelete={() => ondeletecard(card.id)}
      />
    {/each}
  </div>

  {#if editable}
    <form class="add" onsubmit={(e) => void add(e)} data-edit>
      <input bind:value={newTitle} maxlength="120" aria-label={t('m.kanban.newCard', 'New card title')} placeholder={t('m.kanban.newCardPh', 'Add a card')} />
      <Button type="submit" size="sm">{t('m.kanban.add', 'Add')}</Button>
    </form>
  {/if}
</section>

<style>
  .col {
    flex: 0 0 min(18rem, 86vw); scroll-snap-align: start; display: flex; flex-direction: column; gap: 0.5rem; padding: 0.6rem;
    background: var(--db-surface-2, #eef0f4); border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid #c9ced6);
  }
  .col.over { border: 2px solid var(--db-warn, var(--db-accent)); }
  header { display: flex; align-items: baseline; gap: 0.5rem; flex-wrap: wrap; }
  h3 { margin: 0; overflow-wrap: anywhere; }
  .count { color: var(--db-muted, #4a5260); }
  .warn { font-weight: 700; text-decoration: underline; }
  .cards { display: flex; flex-direction: column; gap: 0.5rem; }
  .row { display: flex; flex-wrap: wrap; gap: 0.3rem; align-items: center; }
  .row button {
    font: inherit; min-width: 2.2rem; min-height: 2.2rem; cursor: pointer; color: inherit; background: transparent;
    border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
  }
  .row button:disabled { opacity: 0.4; cursor: default; }
  .row button:focus-visible, input:focus-visible { outline: 2px solid var(--db-accent, currentColor); outline-offset: 2px; }
  .settings, .add { display: flex; gap: 0.4rem; }
  .settings { flex-direction: column; }
  .add input, .settings input { flex: 1; min-width: 0; font: inherit; min-height: 2.2rem; color: inherit; background: var(--db-surface, #fff); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); padding: 0.2rem 0.4rem; }
  label { display: flex; flex-direction: column; gap: 0.15rem; }
  @media (pointer: coarse) { .row button, .add input, .settings input { min-width: 44px; min-height: 44px; } }
</style>
