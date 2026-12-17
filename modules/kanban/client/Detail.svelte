<script lang="ts">
  import type { DetailProps } from '@dash/contract';
  import { Button, Empty } from '@dash/ui';
  import type { KanbanSnapshot } from '../server/model.js';

  let { data, t, close }: DetailProps<KanbanSnapshot> = $props();
</script>

<section>
  <h2>{t('m.kanban.detail', 'Kanban')}</h2>
  {#if !data || data.boards.length === 0}
    <Empty text={t('m.kanban.noBoards', 'No board yet. Open the Kanban page to create one.')} />
  {:else}
    {#each data.boards as board (board.id)}
      <h3 data-user>{board.name}</h3>
      {#each board.columns as col (col.id)}
        <h4><span data-user>{col.name}</span> <span data-value>{col.cards.length}</span></h4>
        <ul>
          {#each col.cards as card (card.id)}<li data-user>{card.title}</li>{/each}
        </ul>
      {/each}
    {/each}
    <p>{t('m.kanban.pageHint', 'Open the Kanban page to move and edit cards.')}</p>
  {/if}
  <Button onclick={() => close()}>{t('m.kanban.close', 'Close')}</Button>
</section>
