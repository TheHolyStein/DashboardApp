<script lang="ts">
  // Breathe tile: streak, minutes this week and one start button that opens the session runner (the detail view).
  // Starting a session records only the caller's own state, so it is not an edit control.
  // The pushed snapshot holds nothing private (shared-page viewers receive it); the numbers come from the caller-scoped GET /stats.
  import { onMount, untrack } from 'svelte';
  import { Button } from '@dash/ui';
  import type { TileProps } from '@dash/contract';
  import type { Settings, Snapshot, Stats } from '../manifest.js';

  let { data, isOwner, api, openDetail, t }: TileProps<Snapshot, Settings> = $props();

  let stats = $state.raw<Stats | undefined>();
  async function load(): Promise<void> {
    if (!isOwner) return;
    try {
      stats = await api.get<Stats>('/stats');
    } catch {
      /* keep the numbers shown */
    }
  }
  onMount(() => void load());
  // A logged session or a new local day changes the numbers.
  let seen = untrack(() => `${data?.version}:${data?.day}`);
  $effect(() => {
    const key = `${data?.version}:${data?.day}`;
    untrack(() => {
      if (key !== seen) {
        seen = key;
        void load();
      }
    });
  });
</script>

<section class="breathe">
  <h3>{t('m.breathe.title', 'Breathe')}</h3>
  {#if data?.suggest}
    <p class="suggest">{t('m.breathe.suggest', 'Break time: breathe?')}</p>
  {/if}
  <p><span>{t('m.breathe.streak', 'Streak (days)')}</span> <span data-value>{stats?.streak ?? 0}</span></p>
  <p class="muted"><span>{t('m.breathe.minutesWeek', 'Minutes this week')}</span> <span data-value>{stats?.minutesWeek ?? 0}</span></p>
  {#if isOwner}
    <Button variant="primary" onclick={() => openDetail()}>{t('m.breathe.start', 'Start')}</Button>
  {/if}
</section>

<style>
  .breathe {
    container-type: inline-size;
    height: 100%;
    display: grid;
    gap: 0.25rem;
    align-content: safe center;
    justify-items: start;
    color: var(--db-fg);
  }
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: 0.95rem;
    font-weight: 600;
  }
  .muted {
    color: var(--db-muted);
  }
  .suggest {
    font-weight: 600;
    color: var(--db-accent);
  }
</style>
