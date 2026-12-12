<script lang="ts">
  // Focus tile. Shows the time left of the current phase and one primary control (start, pause or resume).
  // The control carries data-edit, so it is not rendered at level view or on a shared page. The tile frame
  // opens the detail pane when activated, which holds the full controls.
  import { untrack } from 'svelte';
  import { Button, InlineError, serial } from '@dash/ui';
  import type { TileProps } from '@dash/contract';
  import type { Settings, Snapshot } from '../manifest.js';
  import Ring from './Ring.svelte';
  import { useClock } from './clock.svelte.js';
  import { IDLE_SNAPSHOT, accept, displaySec, fractionOf, mmss, phaseLabel } from './timer.js';

  let { data, settings, level, isOwner, api, t }: TileProps<Snapshot, Settings> = $props();

  // The held snapshot is the single source of truth; an older or reordered push is ignored (see `accept`).
  let held = $state.raw<Snapshot>(untrack(() => data ?? IDLE_SNAPSHOT));
  $effect.pre(() => {
    const next = data;
    untrack(() => {
      if (next) held = accept(held, next);
    });
  });

  const clock = useClock(() => held.endsAt !== null);
  const nowMs = $derived(clock.now.getTime());
  const readout = $derived(mmss(displaySec(held, settings, nowMs)));
  const fraction = $derived(fractionOf(held, settings, nowMs));

  const phaseText = $derived(phaseLabel(held.phase, t));
  const paused = $derived(held.phase !== 'idle' && held.endsAt === null);
  const primary = $derived.by((): { type: string; label: string } => {
    if (held.phase === 'idle') return { type: 'start', label: t('m.focus.start', 'Start') };
    if (paused) return { type: 'resume', label: t('m.focus.resume', 'Resume') };
    return { type: 'pause', label: t('m.focus.pause', 'Pause') };
  });

  let busy = $state(false);
  let failed = $state(false);
  let lastType = 'start';
  const send = serial(async (type: string): Promise<void> => {
    busy = true;
    failed = false;
    lastType = type;
    try {
      held = accept(held, await api.post<Snapshot>('/action', { type }));
    } catch {
      failed = true; // a svelte:boundary does not catch async errors
    } finally {
      busy = false;
    }
  });
</script>

<section class="focus">
  <h3>{t('m.focus.title', 'Focus')}</h3>
  <div class="row">
    <Ring fraction={fraction} label={t('m.focus.ringLabel', '{time} left', { time: readout })} text={readout} />
    <div class="info">
      <p><span>{phaseText}</span>{#if paused} <span class="muted">{t('m.focus.paused', 'Paused')}</span>{/if}</p>
      <p class="rounds"><span>{t('m.focus.roundsToday', 'Rounds today')}</span> <span data-value>{held.completedToday}</span></p>
      {#if level === 'edit' && isOwner}
        <Button data-edit busy={busy} variant="primary" onclick={() => void send(primary.type)}>{primary.label}</Button>
      {/if}
      {#if failed}<InlineError message={t('m.focus.failed', 'Could not save.')} onretry={() => send(lastType)} />{/if}
    </div>
  </div>
</section>

<style>
  .focus {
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
