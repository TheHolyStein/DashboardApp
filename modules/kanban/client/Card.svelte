<script lang="ts">
  import { ConfirmButton, Button, UserChip, formatDateTime } from '@dash/ui';
  import { COLORS, type CardDto, type Dir } from '../server/model.js';
  import { COLOR_VAR, dueInstant } from './format.js';
  import type { CardPatch } from './store.svelte.js';

  type Props = {
    card: CardDto;
    col: number;
    cols: number;
    row: number;
    rows: number;
    last: boolean;
    editable: boolean;
    users: ReadonlyArray<{ id: string; name: string }>;
    today: string;
    t: (key: string, fallback: string, vars?: Record<string, string | number>) => string;
    locale: string;
    onmove: (dir: Dir) => void;
    onsave: (patch: CardPatch) => Promise<boolean>;
    onarchive: () => void;
    ondelete: () => void;
  };
  let { card, col, cols, row, rows, last, editable, users, today, t, locale, onmove, onsave, onarchive, ondelete }: Props = $props();

  let editing = $state(false);
  let title = $state('');
  let notes = $state('');
  let assignee = $state('');
  let due = $state('');
  let color = $state('');

  const assigneeName = $derived(users.find((u) => u.id === card.assigneeId)?.name ?? null);
  const overdue = $derived(card.due !== null && card.due < today && !last);
  const colorNames = $derived<Record<string, string>>({
    red: t('m.kanban.color.red', 'Red'),
    orange: t('m.kanban.color.orange', 'Orange'),
    yellow: t('m.kanban.color.yellow', 'Yellow'),
    green: t('m.kanban.color.green', 'Green'),
    blue: t('m.kanban.color.blue', 'Blue'),
    violet: t('m.kanban.color.violet', 'Violet'),
  });

  function open(): void {
    title = card.title;
    notes = card.notes;
    assignee = card.assigneeId ?? '';
    due = card.due ?? '';
    color = card.color ?? '';
    editing = true;
  }
  async function save(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const ok = await onsave({
      title: title.trim(),
      notes,
      assigneeId: assignee === '' ? null : assignee,
      due: due === '' ? null : due,
      color: color === '' ? null : (color as (typeof COLORS)[number]),
    });
    if (ok) editing = false;
  }
</script>

<article class="card" data-card={card.id} tabindex="-1" style:--kc={card.color ? COLOR_VAR[card.color] : undefined} data-color={card.color ?? undefined}>
  {#if editing}
    <form onsubmit={(e) => void save(e)} data-edit>
      <label>{t('m.kanban.cardTitle', 'Title')}<input bind:value={title} maxlength="120" required /></label>
      <label>{t('m.kanban.cardNotes', 'Notes')}<textarea bind:value={notes} maxlength="2000" rows="3"></textarea></label>
      <label>
        {t('m.kanban.cardAssignee', 'Assigned to')}
        <select bind:value={assignee}>
          <option value="">{t('m.kanban.nobody', 'Nobody')}</option>
          {#each users as u (u.id)}<option value={u.id} data-user>{u.name}</option>{/each}
        </select>
      </label>
      <label>{t('m.kanban.cardDue', 'Due date')}<input type="date" bind:value={due} /></label>
      <label>
        {t('m.kanban.cardColor', 'Colour')}
        <select bind:value={color}>
          <option value="">{t('m.kanban.noColor', 'None')}</option>
          {#each COLORS as c (c)}<option value={c}>{colorNames[c]}</option>{/each}
        </select>
      </label>
      <div class="row">
        <Button type="submit">{t('m.kanban.save', 'Save')}</Button>
        <Button type="button" onclick={() => (editing = false)}>{t('m.kanban.cancel', 'Cancel')}</Button>
      </div>
    </form>
  {:else}
    <p class="title" data-user>{card.title}</p>
    {#if card.notes}<p class="notes" data-user>{card.notes}</p>{/if}
    <p class="meta">
      {#if card.color}<span class="sr">{colorNames[card.color]}</span>{/if}
      {#if card.due}
        <span class:overdue>
          {#if overdue}{t('m.kanban.overdue', 'Overdue')}: {/if}<span data-value>{formatDateTime(dueInstant(card.due), { timeZone: 'UTC', locale, style: 'date' })}</span>
        </span>
      {/if}
      {#if card.assigneeId && assigneeName}<UserChip id={card.assigneeId} name={assigneeName} size="sm" />{/if}
    </p>
    {#if editable}
      <div class="row" data-edit>
        <button type="button" data-move="left" disabled={col === 0} onclick={() => onmove('left')} aria-label={t('m.kanban.moveLeft', 'Move to previous column')}><span aria-hidden="true">←</span></button>
        <button type="button" data-move="up" disabled={row === 0} onclick={() => onmove('up')} aria-label={t('m.kanban.moveUp', 'Move up')}><span aria-hidden="true">↑</span></button>
        <button type="button" data-move="down" disabled={row === rows - 1} onclick={() => onmove('down')} aria-label={t('m.kanban.moveDown', 'Move down')}><span aria-hidden="true">↓</span></button>
        <button type="button" data-move="right" disabled={col === cols - 1} onclick={() => onmove('right')} aria-label={t('m.kanban.moveRight', 'Move to next column')}><span aria-hidden="true">→</span></button>
        <button type="button" data-action="edit" onclick={open}>{t('m.kanban.edit', 'Edit')}</button>
        {#if last}<button type="button" data-action="archive" onclick={onarchive}>{t('m.kanban.archive', 'Archive')}</button>{/if}
        <ConfirmButton label={t('m.kanban.delete', 'Delete')} confirmLabel={t('m.kanban.deleteSure', 'Delete card?')} size="sm" onconfirm={ondelete} />
      </div>
    {/if}
  {/if}
</article>

<style>
  .card {
    display: flex; flex-direction: column; gap: 0.35rem; padding: 0.55rem 0.7rem; background: var(--db-surface, #fff); color: var(--db-fg, #15181d);
    border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); border-left: 6px solid var(--kc, var(--db-border-color, #c9ced6));
  }
  .card:focus-visible, button:focus-visible { outline: 2px solid var(--db-accent, currentColor); outline-offset: 2px; }
  p { margin: 0; }
  .title { font-weight: 600; overflow-wrap: anywhere; }
  .notes { color: var(--db-muted, #4a5260); overflow-wrap: anywhere; white-space: pre-wrap; }
  .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
  .overdue { font-weight: 700; text-decoration: underline; }
  .row { display: flex; flex-wrap: wrap; gap: 0.3rem; }
  .row button {
    font: inherit; min-width: 2.2rem; min-height: 2.2rem; padding: 0 0.5rem; cursor: pointer; color: inherit; background: transparent;
    border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
  }
  .row button:disabled { opacity: 0.4; cursor: default; }
  form { display: flex; flex-direction: column; gap: 0.5rem; }
  label { display: flex; flex-direction: column; gap: 0.15rem; }
  input, textarea, select { font: inherit; min-height: 2.2rem; color: inherit; background: var(--db-surface, #fff); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); padding: 0.2rem 0.4rem; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  @media (pointer: coarse) { .row button { min-width: 44px; min-height: 44px; } input, textarea, select { min-height: 44px; } }
</style>
