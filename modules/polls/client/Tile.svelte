<script lang="ts">
  // Polls tile: open polls from the shared snapshot that the viewer has not voted in. The viewer's own choices come from
  // GET /mine (never from the snapshot, which carries no per-user data). Quick vote is one tap on a single-choice option.
  import type { TileProps } from '@dash/contract';
  import type { Snapshot, SnapshotPoll } from '../manifest.js';

  let { data, api, t, openDetail, size }: TileProps<Snapshot> = $props();

  let mine = $state<Record<string, string[]>>({});
  let failed = $state(false);
  let busyId = $state<string | null>(null);

  async function loadMine(): Promise<void> {
    try {
      mine = ((await api.get('/mine')) as { mine: Record<string, string[]> }).mine;
    } catch {
      // keep what is shown; the tile still lists open polls
    }
  }
  $effect(() => {
    void data?.rev;
    void loadMine();
  });

  const todo = $derived((data?.polls ?? []).filter((p) => (mine[p.id]?.length ?? 0) === 0));
  const shown = $derived(todo.slice(0, size && size.h >= 4 ? 3 : size && size.h >= 3 ? 2 : 1));

  async function quick(poll: SnapshotPoll, optionId: string): Promise<void> {
    busyId = poll.id;
    failed = false;
    try {
      await api.post(`/polls/${poll.id}/vote`, { optionIds: [optionId] });
      mine = { ...mine, [poll.id]: [optionId] };
    } catch {
      failed = true;
    } finally {
      busyId = null;
    }
  }
</script>

<section class="tile">
  <h3>{t('m.polls.title', 'Polls')}</h3>
  {#if !data}
    <p class="muted">{t('m.polls.loading', 'Loading')}</p>
  {:else if data.polls.length === 0}
    <p class="muted">{t('m.polls.tile.none', 'No open polls.')}</p>
  {:else if todo.length === 0}
    <p class="muted">{t('m.polls.tile.done', 'You voted in every open poll.')}</p>
  {:else}
    <ul class="list">
      {#each shown as poll (poll.id)}
        <li>
          <p class="q" data-user>{poll.question}</p>
          {#if poll.multiple}
            <button type="button" class="opt" onclick={() => openDetail()}>{t('m.polls.tile.several', 'Pick several')}</button>
          {:else}
            <div class="opts">
              {#each poll.options.slice(0, 4) as o (o.id)}
                <button type="button" class="opt" disabled={busyId === poll.id} onclick={() => void quick(poll, o.id)}>
                  <span data-user>{o.label}</span>
                </button>
              {/each}
              {#if poll.options.length > 4}
                <button type="button" class="opt" onclick={() => openDetail()}>{t('m.polls.tile.more', 'More options')}</button>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if todo.length > shown.length}
      <p class="muted"><span data-value>{todo.length - shown.length}</span> {t('m.polls.tile.waiting', 'more polls waiting')}</p>
    {/if}
  {/if}
  {#if failed}<p class="muted" role="alert">{t('m.polls.failed', 'Could not save.')}</p>{/if}
</section>

<style>
  .tile { container-type: inline-size; color: var(--db-fg); min-width: 0; }
  h3 { margin: 0 0 0.4em; font-family: var(--db-font-heading); }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--db-gap); }
  .q { margin: 0 0 0.3em; font-weight: 600; overflow-wrap: anywhere; }
  .opts { display: flex; flex-wrap: wrap; gap: 0.3em; }
  .opt {
    min-height: 2.2em; padding: 0.2em 0.7em; color: var(--db-fg); background: var(--db-surface-2);
    border: 1px solid var(--db-border-color); border-radius: var(--db-radius); font: inherit; cursor: pointer;
  }
  .opt:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 2px; }
  .opt:disabled { opacity: 0.6; }
  .muted { color: var(--db-muted); margin: 0.3em 0 0; }
  @media (pointer: coarse) { .opt { min-height: 44px; } }
</style>
