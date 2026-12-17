<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { Mine, Snapshot } from '../manifest.js';
  import Question from './Question.svelte';

  let { data, api, size, t, openDetail }: TileProps<Snapshot> = $props();

  // The caller's own state (answered? correct answer?) is fetched, never part of the shared snapshot.
  let mine = $state.raw<Mine | undefined>(undefined);
  $effect(() => {
    // Reload when the day changes or anyone answers (this user's answer also arrives via onmine).
    void data?.date;
    void data?.answeredToday.length;
    let live = true;
    api.get<Mine>('/mine').then(
      (m) => {
        if (live) mine = m;
      },
      () => {
        if (live) mine = undefined;
      },
    );
    return () => {
      live = false;
    };
  });
  const mineToday = $derived(mine && data && mine.date === data.date ? mine : undefined);
</script>

<section>
  <h3>{t('m.trivia.title', 'Trivia')}</h3>
  {#if data}
    <Question {data} mine={mineToday} {api} {t} compact={size.h < 2} onopen={() => openDetail()} onmine={(m) => (mine = m)} />
  {:else}
    <p>{t('m.trivia.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  section { height: 100%; overflow: auto; min-height: 0; color: var(--db-fg); font-family: var(--db-font-body); }
  h3 { margin: 0 0 0.25rem; font-family: var(--db-font-heading); font-size: 1rem; }
  p { margin: 0.15rem 0; }
</style>
