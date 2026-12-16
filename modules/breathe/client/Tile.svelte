<script lang="ts">
  // Breathe tile: streak, minutes this week and one start button that opens the session runner (the detail view).
  // Starting a session records only the caller's own state, so it is not an edit control.
  import { Button } from '@dash/ui';
  import type { TileProps } from '@dash/contract';
  import type { Settings, Snapshot } from '../manifest.js';

  let { data, isOwner, openDetail, t }: TileProps<Snapshot, Settings> = $props();
</script>

<section class="breathe">
  <h3>{t('m.breathe.title', 'Breathe')}</h3>
  {#if data?.suggest}
    <p class="suggest">{t('m.breathe.suggest', 'Break time: breathe?')}</p>
  {/if}
  <p><span>{t('m.breathe.streak', 'Streak (days)')}</span> <span data-value>{data?.streak ?? 0}</span></p>
  <p class="muted"><span>{t('m.breathe.minutesWeek', 'Minutes this week')}</span> <span data-value>{data?.minutesWeek ?? 0}</span></p>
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
