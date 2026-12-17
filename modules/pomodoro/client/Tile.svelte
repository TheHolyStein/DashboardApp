<script lang="ts">
  // Pomodoro tile. Shows the time left of the current phase, rounds against the daily goal and one primary control
  // (start, pause or resume). The control carries data-edit, so it is not rendered at level view or on a shared page.
  import { Button, InlineError, serial } from '@dash/ui';
  import type { TileProps } from '@dash/contract';
  import type { Settings, Snapshot } from '../manifest.js';
  import Ring from './Ring.svelte';
  import { useLive } from './live.svelte.js';
  import { unlockAudio } from './sound.js';
  import { fractionOf, displaySec, isWaiting, mmss, phaseLabel } from './timer.js';

  let { data, level, isOwner, api, t }: TileProps<Snapshot, Settings> = $props();

  const live = useLive(() => data, () => isOwner, () => api);
  const held = $derived(live.held);
  const readout = $derived(mmss(displaySec(held, live.nowMs)));
  const fraction = $derived(fractionOf(held, live.nowMs));
  const paused = $derived(held.phase !== 'idle' && held.endsAt === null);
  const primary = $derived.by((): { type: string; label: string } => {
    if (held.phase === 'idle') return { type: 'start', label: t('m.pomodoro.start', 'Start') };
    if (paused) return { type: 'resume', label: isWaiting(held) ? t('m.pomodoro.start', 'Start') : t('m.pomodoro.resume', 'Resume') };
    return { type: 'pause', label: t('m.pomodoro.pause', 'Pause') };
  });

  let busy = $state(false);
  let failed = $state(false);
  let lastType = 'start';
  const send = serial(async (type: string): Promise<void> => {
    busy = true;
    failed = false;
    lastType = type;
    try {
      live.apply(await api.post<Snapshot>('/action', { type }));
    } catch {
      failed = true; // a svelte:boundary does not catch async errors
    } finally {
      busy = false;
    }
  });
</script>

<section class="pomodoro">
  <h3>{t('m.pomodoro.title', 'Pomodoro')}</h3>
  <div class="row">
    <Ring {fraction} label={t('m.pomodoro.ringLabel', '{time} left', { time: readout })} text={readout} />
    <div class="info">
      <p><span>{phaseLabel(held, t)}</span>{#if paused && !isWaiting(held)} <span class="muted">{t('m.pomodoro.paused', 'Paused')}</span>{/if}</p>
      <p class="rounds"><span>{t('m.pomodoro.rounds', 'Rounds')}</span> <span data-value>{held.completedToday}/{held.goal}</span></p>
      {#if isOwner && live.mine.label}<p class="muted" data-user>{live.mine.label}</p>{/if}
      {#if level === 'edit' && isOwner}
        <Button
          data-edit
          {busy}
          variant="primary"
          onclick={() => {
            unlockAudio();
            void send(primary.type);
          }}>{primary.label}</Button>
      {/if}
      {#if failed}<InlineError message={t('m.pomodoro.failed', 'Could not save.')} onretry={() => send(lastType)} />{/if}
    </div>
  </div>
</section>

<style>
  .pomodoro {
    container-type: inline-size;
    height: 100%;
    display: grid;
    gap: 0.25rem;
    align-content: safe center;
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
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.5rem 1rem;
  }
  .info {
    display: grid;
    gap: 0.25rem;
    justify-items: start;
    font-size: 0.9rem;
  }
  .muted,
  .rounds {
    color: var(--db-muted);
  }
</style>
