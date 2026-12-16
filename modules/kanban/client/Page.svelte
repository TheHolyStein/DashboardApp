<script lang="ts">
  import { tick } from 'svelte';
  import type { PageProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError } from '@dash/ui';
  import type { Dir, KanbanSnapshot } from '../server/model.js';
  import Column from './Column.svelte';
  import { localDate } from './format.js';
  import { KanbanStore } from './store.svelte.js';

  let { data, level, api, t, locale, timeZone, users, now, params }: PageProps<KanbanSnapshot> = $props();

  const store = new KanbanStore(() => api);
  const editable = $derived(level === 'edit');
  const today = $derived(localDate(now(), timeZone));

  let chosen = $state<string | null>(null);
  let managing = $state(false);
  let announce = $state('');
  let root = $state<HTMLElement>();
  let newBoard = $state('');
  let colName = $state('');
  let showArchived = $state(false);

  const boards = $derived(store.snap?.boards ?? []);
  const board = $derived(boards.find((b) => b.id === (chosen ?? params['board'])) ?? boards[0]);
  let boardName = $derived(board?.name ?? '');

  $effect(() => {
    store.push(data);
  });
  $effect(() => {
    if (!data) void store.refresh();
  });
  // The archive is not part of the snapshot: load it when opened and whenever the board changes underneath.
  $effect(() => {
    void store.snap;
    if (showArchived) void store.loadArchived();
  });
  const archivedHere = $derived(store.archived.filter((a) => a.boardId === board?.id));

  async function moveCard(id: string, dir: Dir): Promise<void> {
    const ok = await store.moveCard(id, dir);
    if (!ok) return;
    await tick();
    const col = board?.columns.find((c) => c.cards.some((k) => k.id === id));
    if (col) announce = t('m.kanban.moved', 'Moved to {column}', { column: col.name });
    const card = root?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`);
    const same = card?.querySelector<HTMLButtonElement>(`[data-move="${dir}"]`);
    (same && !same.disabled ? same : card)?.focus();
  }

  async function archive(id: string): Promise<void> {
    if (await store.archiveCard(id)) announce = t('m.kanban.archived', 'Card archived');
  }

  async function createBoard(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const name = newBoard.trim();
    if (!name) return;
    const cols = [t('m.kanban.col.todo', 'To do'), t('m.kanban.col.doing', 'Doing'), t('m.kanban.col.done', 'Done')];
    if (await store.createBoard(name, cols)) {
      newBoard = '';
      chosen = store.snap?.boards[store.snap.boards.length - 1]?.id ?? null;
    }
  }
  async function addColumn(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const name = colName.trim();
    if (board && name && (await store.addColumn(board.id, name, null))) colName = '';
  }
  async function renameBoard(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const name = boardName.trim();
    if (board && name) await store.renameBoard(board.id, name);
  }
</script>

<section class="page" bind:this={root}>
  <header>
    <h2>{t('m.kanban.title', 'Kanban')}</h2>
    {#if boards.length > 1}
      <div class="tabs" role="group" aria-label={t('m.kanban.boards', 'Boards')}>
        {#each boards as b (b.id)}
          <button type="button" aria-pressed={b.id === board?.id} onclick={() => (chosen = b.id)} data-user>{b.name}</button>
        {/each}
      </div>
    {/if}
    {#if editable && board}
      <Button onclick={() => (managing = !managing)} data-edit aria-pressed={managing}>{t('m.kanban.manage', 'Edit board')}</Button>
    {/if}
  </header>

  {#if store.failure}
    <InlineError
      message={store.failure === 'invalid' ? t('m.kanban.invalid', 'That is not allowed.') : store.failure === 'load' ? t('m.kanban.loadFailed', 'Could not load the board.') : t('m.kanban.failed', 'Could not save.')}
      onretry={() => store.retry()}
    />
  {/if}

  {#if editable && managing && board}
    <div class="manage" data-edit>
      <form onsubmit={(e) => void renameBoard(e)}>
        <label>{t('m.kanban.boardName', 'Board name')}<input bind:value={boardName} maxlength="60" required /></label>
        <Button type="submit" size="sm">{t('m.kanban.save', 'Save')}</Button>
      </form>
      <form onsubmit={(e) => void addColumn(e)}>
        <label>{t('m.kanban.newColumn', 'New column')}<input bind:value={colName} maxlength="40" required /></label>
        <Button type="submit" size="sm">{t('m.kanban.add', 'Add')}</Button>
      </form>
      <ConfirmButton label={t('m.kanban.deleteBoard', 'Delete board')} confirmLabel={t('m.kanban.deleteBoardSure', 'Delete board and its cards?')} onconfirm={() => void store.deleteBoard(board.id)} />
    </div>
  {/if}

  {#if !store.snap}
    <p class="muted">{t('m.kanban.loading', 'Loading')}</p>
  {:else if !board}
    <Empty text={t('m.kanban.noBoards', 'No board yet. Open the Kanban page to create one.')} />
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="scroller" role="region" aria-label={t('m.kanban.board', 'Board')} tabindex="0">
      {#each board.columns as column, i (column.id)}
        <Column
          {column} index={i} total={board.columns.length} {editable} {managing} {users} {today} {t} {locale}
          onmovecard={(id, dir) => void moveCard(id, dir)}
          onsavecard={(id, patch) => store.updateCard(id, patch)}
          onarchive={(id) => void archive(id)}
          ondeletecard={(id) => void store.deleteCard(id)}
          onaddcard={(title) => store.addCard(column.id, title)}
          onupdate={(patch) => store.updateColumn(column.id, patch)}
          onmovecolumn={(dir) => void store.moveColumn(column.id, dir)}
          ondelete={() => void store.deleteColumn(column.id)}
        />
      {/each}
    </div>
  {/if}

  {#if editable && store.snap && (boards.length === 0 || managing)}
    <form class="newboard" onsubmit={(e) => void createBoard(e)} data-edit>
      <label>{t('m.kanban.newBoard', 'New board')}<input bind:value={newBoard} maxlength="60" required /></label>
      <Button type="submit">{t('m.kanban.createBoard', 'Create board')}</Button>
    </form>
  {/if}

  {#if board}
    <div class="archive">
      <Button onclick={() => (showArchived = !showArchived)} aria-expanded={showArchived}>{t('m.kanban.archivedList', 'Archived')}</Button>
      {#if showArchived}
        {#if archivedHere.length === 0}
          <Empty text={t('m.kanban.archivedEmpty', 'No archived cards.')} />
        {:else}
          <ul>
            {#each archivedHere as a (a.id)}
              <li>
                <span data-user>{a.title}</span>
                {#if editable}
                  <span class="row" data-edit>
                    <Button size="sm" onclick={() => void store.restoreCard(a.id)}>{t('m.kanban.restore', 'Restore')}</Button>
                    <ConfirmButton label={t('m.kanban.delete', 'Delete')} confirmLabel={t('m.kanban.deleteSure', 'Delete card?')} size="sm" onconfirm={() => void store.deleteArchived(a.id).then(() => store.loadArchived())} />
                  </span>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </div>
  {/if}

  <p class="sr" role="status" aria-live="polite">{announce}</p>
</section>

<style>
  .page { display: flex; flex-direction: column; gap: 0.7rem; min-width: 0; }
  h2 { margin: 0; }
  header { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; }
  .tabs { display: inline-flex; flex-wrap: wrap; gap: 0.3rem; }
  .tabs button {
    font: inherit; min-height: 44px; padding: 0 0.9rem; cursor: pointer; color: var(--db-fg, #15181d); background: transparent;
    border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
  }
  .tabs button[aria-pressed='true'] { background: var(--db-surface-2, #eef0f4); border: 2px solid var(--db-accent); font-weight: 600; }
  .tabs button:focus-visible { outline: 2px solid var(--db-accent, currentColor); outline-offset: 2px; }
  .scroller { display: flex; gap: 0.7rem; overflow-x: auto; align-items: flex-start; scroll-snap-type: x proximity; padding-bottom: 0.5rem; }
  .manage, .manage form, .newboard { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: flex-end; }
  label { display: flex; flex-direction: column; gap: 0.15rem; }
  input { font: inherit; min-height: 2.2rem; color: inherit; background: var(--db-surface, #fff); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); padding: 0.2rem 0.4rem; }
  .archive ul { list-style: none; margin: 0.5rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.4rem; }
  .archive li { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
  .row { display: inline-flex; gap: 0.3rem; }
  .muted { color: var(--db-muted, #4a5260); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  @media (pointer: coarse) { input { min-height: 44px; } }
  @media (prefers-reduced-motion: reduce) { .scroller { scroll-behavior: auto; } }
</style>
