<script lang="ts">
  // Notes tile: the pushed snapshot only (pinned first, then newest, `max` notes). It works without any route call, so it
  // is the same for the owner and on a shared page. A private board's notes are never in the snapshot.
  import { untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { formatDateTime } from '@dash/ui';
  import type { Settings, Snapshot } from '../manifest.js';
  import NoteCard from './NoteCard.svelte';
  import { newer } from './model.js';

  let { data: pushed, updatedAt, locale, timeZone, t }: TileProps<Snapshot, Settings> = $props();

  // A snapshot older than the one on screen (a late or reordered push) is ignored; a new server epoch always wins.
  let data = $state.raw<Snapshot | undefined>(untrack(() => pushed));
  $effect.pre(() => {
    const next = pushed;
    untrack(() => {
      if (next) data = newer(data ?? null, next);
    });
  });

  const time = $derived(
    updatedAt ? formatDateTime(updatedAt, { locale, timeZone, style: 'time' }) : '',
  );
  const more = $derived(data ? data.total - data.notes.length : 0);
</script>

<section class="tile">
  <h3>{t('m.notes.title', 'Notes')}</h3>
  {#if !data}
    <p class="muted">{t('m.notes.loading', 'Loading')}</p>
  {:else if data.hidden}
    <p class="muted">{t('m.notes.private', 'Private board. Open it to read your notes.')}</p>
  {:else if data.notes.length === 0}
    <p class="muted">{t('m.notes.empty', 'No notes yet.')}</p>
  {:else}
    <ul class="list">
      {#each data.notes as note (note.id)}
        <li>
          <NoteCard
            text={note.text}
            color={note.color}
            pinned={note.pinned}
            author={note.authorName}
            pinLabel={t('m.notes.pinned', 'Pinned')}
          />
        </li>
      {/each}
    </ul>
    {#if more > 0}
      <p class="muted"><span data-value>{more}</span> {t('m.notes.more', 'more')}</p>
    {/if}
  {/if}
  {#if time}<p class="muted"><span data-value>{time}</span></p>{/if}
</section>

<style>
  .tile { container-type: inline-size; color: var(--db-fg); min-width: 0; }
  h3 { margin: 0 0 0.4em; font-family: var(--db-font-heading); }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--db-gap); }
  .muted { color: var(--db-muted); margin: 0.3em 0; }
  /* At the smallest tile size only the first lines of the first notes fit. */
  @container (max-width: 180px) {
    .list li:nth-child(n + 2) { display: none; }
  }
</style>
