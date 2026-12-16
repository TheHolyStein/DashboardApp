<script lang="ts">
  // Eisenhower tile: 2x2 grid with the open count and the top item per quadrant. A shared matrix reads the pushed snapshot only.
  // A private matrix pushes no data (page viewers must not see it), so its owner loads the list and reloads when the revision moves.
  import { onMount, untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import type { ItemList, Quadrant, Settings, Snapshot } from '../manifest.js';
  import { QUADRANTS } from '../manifest.js';
  import { newer, summarise } from './model.js';

  let { data: pushed, isOwner, api, t }: TileProps<Snapshot, Settings> = $props();

  let data = $state.raw<Snapshot | undefined>(untrack(() => pushed));
  $effect.pre(() => {
    const next = pushed;
    untrack(() => {
      if (next) data = newer(data ?? null, next);
    });
  });

  let loaded = $state.raw<ItemList | null>(null);
  let failed = $state(false);
  const load = async (): Promise<void> => {
    try {
      loaded = newer(loaded, await api.get<ItemList>('/items'));
      failed = false;
    } catch {
      failed = true;
    }
  };
  onMount(() => {
    if (untrack(() => data?.hidden && isOwner)) void load();
  });
  $effect(() => {
    const snap = data;
    if (!snap?.hidden || !isOwner) return;
    untrack(() => {
      if (!loaded || loaded.epoch !== snap.epoch || loaded.rev < snap.rev) void load();
    });
  });

  const LABEL: Record<Quadrant, string> = $derived({
    do: t('m.matrix.q.do', 'Do now'),
    schedule: t('m.matrix.q.schedule', 'Schedule'),
    delegate: t('m.matrix.q.delegate', 'Delegate'),
    drop: t('m.matrix.q.drop', 'Drop'),
  });
  const quadrants = $derived(data?.hidden ? (loaded ? summarise(loaded.items) : null) : (data?.quadrants ?? null));
</script>

<section class="tile">
  <h3>{t('m.matrix.title', 'Matrix')}</h3>
  {#if !data}
    <p class="muted">{t('m.matrix.loading', 'Loading')}</p>
  {:else if data.hidden && !isOwner}
    <p class="muted">{t('m.matrix.private', 'Private matrix.')}</p>
  {:else if failed}
    <p class="muted" role="alert">{t('m.matrix.loadFailed', 'Could not load the matrix.')}</p>
  {:else if quadrants}
    <div class="grid">
      {#each QUADRANTS as q (q)}
        <div class="cell" data-quadrant={q}>
          <p class="head">
            <span class="name">{LABEL[q]}</span>
            <span class="count" data-value>{quadrants[q].count}</span>
          </p>
          {#if quadrants[q].top}
            <p class="top" data-user>{quadrants[q].top}</p>
          {:else}
            <p class="top muted">{t('m.matrix.none', 'Nothing')}</p>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .tile { color: var(--db-fg); min-width: 0; container-type: inline-size; }
  h3 { margin: 0 0 0.4em; font-family: var(--db-font-heading); }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--db-gap); }
  .cell {
    background: var(--db-surface-2);
    border: 1px solid var(--db-border-color);
    border-radius: var(--db-radius);
    padding: 0.4em 0.5em;
    min-width: 0;
  }
  .cell[data-quadrant='do'] { border-top: 3px solid var(--db-accent); }
  .cell[data-quadrant='schedule'] { border-top: 3px solid var(--db-ok); }
  .cell[data-quadrant='delegate'] { border-top: 3px solid var(--db-warn); }
  p { margin: 0; }
  .head { display: flex; justify-content: space-between; gap: 0.4em; font-size: 0.85em; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count { font-weight: 700; }
  .top { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 0.2em; }
  .muted { color: var(--db-muted); }
  @container (max-width: 200px) {
    .top { display: none; }
  }
</style>
