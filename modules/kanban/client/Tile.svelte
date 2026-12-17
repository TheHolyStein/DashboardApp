<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { KanbanSnapshot, MineDto } from '../server/model.js';
  import { overLimit } from './format.js';

  let { data, stale, api, t, locale }: TileProps<KanbanSnapshot> = $props();

  const boards = $derived(data?.boards ?? []);
  const number = $derived(new Intl.NumberFormat(locale));
  let mine = $state<MineDto | null>(null);

  // "My cards": the server knows who is asking; refetch whenever the household snapshot changes.
  $effect(() => {
    void data;
    if (!data) return;
    api.get<MineDto>('/mine').then(
      (m) => (mine = m && typeof m.count === 'number' ? m : null),
      () => (mine = null),
    );
  });
</script>

<section class:stale>
  {#if !data}
    <p>{t('m.kanban.loading', 'Loading')}</p>
  {:else if boards.length === 0}
    <p>{t('m.kanban.noBoards', 'No board yet. Open the Kanban page to create one.')}</p>
  {:else}
    {#each boards as board (board.id)}
      <h3 data-user>{board.name}</h3>
      <ul class="counts">
        {#each board.columns as col (col.id)}
          <li class:over={overLimit(col)}>
            <span data-user>{col.name}</span>
            <span data-value>{number.format(col.cards.length)}{col.wip !== null ? ` / ${number.format(col.wip)}` : ''}</span>
            {#if overLimit(col)}<span class="sr">{t('m.kanban.overLimit', 'Over the limit')}</span>{/if}
          </li>
        {/each}
      </ul>
    {/each}
    {#if mine}
      <p class="mine">{t('m.kanban.mine', 'Assigned to me')}: <span data-value>{number.format(mine.count)}</span></p>
    {/if}
  {/if}
</section>

<style>
  section { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
  h3 { margin: 0; overflow-wrap: anywhere; }
  .counts { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.3rem 0.8rem; }
  .counts li { display: inline-flex; gap: 0.35rem; }
  .counts li.over [data-value] { color: var(--db-warn, var(--db-fg)); font-weight: 700; text-decoration: underline; }
  .mine { margin: 0; color: var(--db-muted, inherit); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
