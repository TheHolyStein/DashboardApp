<script lang="ts">
  // One item. Interactive parts carry `data-edit` and are only rendered when `canEdit` (level edit AND owner).
  import type { Translate } from '@dash/contract';
  import { Button, ChecklistRow, Icon } from '@dash/ui';
  import { formatDue } from './format.js';
  import { isIconKey, type Row } from './model.js';

  type Props = {
    row: Row;
    t: Translate;
    locale: string;
    timeZone: string;
    canEdit: boolean;
    busy?: boolean;
    /** Detail only: an edit button, drag handle and move buttons. */
    full?: boolean;
    ontoggle?: (row: Row) => void;
    onedit?: (row: Row) => void;
    onmove?: (row: Row, delta: -1 | 1) => void;
    ondragstart?: (row: Row) => void;
    ondrop?: (row: Row) => void;
    /** Detail: the sub-items shown under the row. */
    subs?: Row[];
    /** Detail: ask inline whether to tick this (parent) row too, after its last sub-item was ticked. */
    confirmParent?: boolean;
    onconfirm?: () => void;
    ondismiss?: () => void;
  };
  let { row, t, locale, timeZone, canEdit, busy = false, full = false, ontoggle, onedit, onmove, ondragstart, ondrop, subs = [], confirmParent = false, onconfirm, ondismiss }: Props = $props();

  const due = $derived(row.due ? formatDue(row.due, { locale, timeZone }) : '');
  const metaOf = (r: Row): string => [r.due ? formatDue(r.due, { locale, timeZone }) : '', r.assigneeName ?? ''].filter(Boolean).join(' · ');
  const labelOf = (r: Row): string => (r.qty ? `${r.title} (${r.qty})` : r.title);
  const movable = $derived(full && canEdit && !row.done);
</script>

{#snippet line(r: Row, tools: boolean)}
  <ChecklistRow
    checked={r.done}
    label={labelOf(r)}
    {...metaOf(r) ? { meta: metaOf(r) } : {}}
    disabled={!canEdit || busy}
    {...r.progress ? { progress: r.progress } : {}}
    ontoggle={() => ontoggle?.(r)}
  >
    {#if canEdit}
      <span class="tools">
        {#if tools && movable}
          <Button data-edit aria-label={t('m.todo.moveUp', 'Move up: {title}', { title: r.title })} onclick={() => onmove?.(r, -1)}>↑</Button>
          <Button data-edit aria-label={t('m.todo.moveDown', 'Move down: {title}', { title: r.title })} onclick={() => onmove?.(r, 1)}>↓</Button>
        {/if}
        <Button data-edit aria-label={t('m.todo.edit', 'Edit: {title}', { title: r.title })} onclick={() => onedit?.(r)}>
          {t('m.todo.editShort', 'Edit')}
        </Button>
      </span>
    {/if}
  </ChecklistRow>
{/snippet}

{#if full}
  <li
    class="row full"
    class:done={row.done}
    class:overdue={row.overdue}
    draggable={movable}
    ondragstart={movable ? () => ondragstart?.(row) : null}
    ondragover={movable ? (e) => e.preventDefault() : null}
    ondrop={movable ? (e) => { e.preventDefault(); ondrop?.(row); } : null}
    data-id={row.id}
  >
    {@render line(row, true)}
    {#if row.note}<p class="note" data-user>{row.note}</p>{/if}
    {#if confirmParent}
      <div class="confirm" role="group" aria-label={t('m.todo.tickParent', 'Tick parent too?')}>
        <span>{t('m.todo.tickParent', 'Tick parent too?')}</span>
        <Button data-edit variant="primary" onclick={() => onconfirm?.()}>{t('m.todo.tickParentYes', 'Yes')}</Button>
        <Button data-edit onclick={() => ondismiss?.()}>{t('m.todo.tickParentNo', 'No')}</Button>
      </div>
    {/if}
    {#if subs.length > 0}
      <ul class="subs">
        {#each subs as sub (sub.id)}
          <li class="row sub" class:done={sub.done} data-id={sub.id}>{@render line(sub, false)}</li>
        {/each}
      </ul>
    {/if}
  </li>
{:else}
<li
  class="row"
  class:done={row.done}
  class:overdue={row.overdue}
  draggable={movable}
  ondragstart={movable ? () => ondragstart?.(row) : null}
  ondragover={movable ? (e) => e.preventDefault() : null}
  ondrop={movable ? (e) => { e.preventDefault(); ondrop?.(row); } : null}
  data-id={row.id}
>
  {#if canEdit}
    <input
      type="checkbox"
      class="check"
      data-edit
      checked={row.done}
      disabled={busy}
      aria-label={row.done ? t('m.todo.reopen', 'Mark as open: {title}', { title: row.title }) : t('m.todo.complete', 'Mark as done: {title}', { title: row.title })}
      onchange={() => ontoggle?.(row)}
    />
  {:else}
    <span class="mark" aria-hidden="true">{row.done ? '✓' : '○'}</span>
  {/if}
  {#if row.icon}
    <span class="icon" aria-hidden="true">
      {#if isIconKey(row.icon)}<Icon name={row.icon} size={16} />{:else}{row.icon}{/if}
    </span>
  {/if}
  <span class="body">
    <span class="title" data-user>{row.title}</span>
    {#if row.qty}<span class="qty" data-user>{row.qty}</span>{/if}
    {#if row.fromCalendar}<span class="chip">{t('m.todo.fromCalendar', 'Calendar')}</span>{/if}
    {#if due || row.assigneeName}
      <span class="meta">
        {#if due}<span class="due" data-value>{due}</span>{/if}
        {#if row.assigneeName}<span class="who" data-user>{row.assigneeName}</span>{/if}
      </span>
    {/if}
    {#if full && row.note}<span class="note" data-user>{row.note}</span>{/if}
  </span>
  {#if full && canEdit}
    <span class="tools">
      {#if movable}
        <Button data-edit aria-label={t('m.todo.moveUp', 'Move up: {title}', { title: row.title })} onclick={() => onmove?.(row, -1)}>↑</Button>
        <Button data-edit aria-label={t('m.todo.moveDown', 'Move down: {title}', { title: row.title })} onclick={() => onmove?.(row, 1)}>↓</Button>
      {/if}
      <Button data-edit aria-label={t('m.todo.edit', 'Edit: {title}', { title: row.title })} onclick={() => onedit?.(row)}>
        {t('m.todo.editShort', 'Edit')}
      </Button>
    </span>
  {/if}
</li>
{/if}

<style>
  .row {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.25rem 0;
    list-style: none;
    color: var(--db-fg);
  }
  .row[draggable='true'] { cursor: grab; }
  .check { flex: none; width: 1.25rem; height: 1.25rem; margin: 0.1rem 0 0; accent-color: var(--db-accent); }
  .check:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .mark, .icon { flex: none; width: 1.25rem; text-align: center; }
  .body { display: flex; flex: 1; flex-wrap: wrap; align-items: baseline; gap: 0 0.5rem; min-width: 0; }
  .title { overflow-wrap: anywhere; }
  .done .title { text-decoration: line-through; color: var(--db-muted); }
  .overdue .due { font-weight: 700; }
  .qty, .meta, .note { color: var(--db-muted); font-size: 0.85em; }
  .meta { display: inline-flex; gap: 0.5rem; }
  .note { flex-basis: 100%; }
  .chip { padding: 0 0.4rem; border: var(--db-border, 1px solid currentColor); border-radius: var(--db-radius, 8px); font-size: 0.75em; color: var(--db-muted); }
  .tools { display: inline-flex; flex: none; gap: 0.25rem; }
  .full { display: block; padding: 0; }
  .full .note { margin: 0 0 0 44px; }
  .subs { margin: 0 0 0 1.5rem; padding: 0; list-style: none; }
  .sub { display: block; padding: 0; }
  .confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin: 0 0 0.25rem 44px; color: var(--db-fg); }
</style>
