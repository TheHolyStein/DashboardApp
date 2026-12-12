<script lang="ts">
  // Focus detail: the full timer with every control, today's rounds and a 14-day chart of focus minutes.
  // Controls carry data-edit and are not rendered at level view or on a shared page (isOwner false). The chart
  // and the controls call caller-scoped routes, so they are not used on a shared page at all.
  import { onMount, untrack } from 'svelte';
  import { Button, Chart, ConfirmButton, InlineError, serial } from '@dash/ui';
  import type { DetailProps } from '@dash/contract';
  import type { Settings, Snapshot, Stats } from '../manifest.js';
  import Ring from './Ring.svelte';
  import { useClock } from './clock.svelte.js';
  import { IDLE_SNAPSHOT, accept, displaySec, fractionOf, mmss, phaseLabel } from './timer.js';

  let { data, settings, level, isOwner, api, t, locale, timeZone }: DetailProps<Snapshot, Settings> = $props();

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
  const paused = $derived(held.phase !== 'idle' && held.endsAt === null);
  const canEdit = $derived(level === 'edit' && isOwner);

  const phaseText = $derived(phaseLabel(held.phase, t));

  let busy = $state(false);
  let failed = $state(false);
  let lastType = 'start';
  let loadFailed = $state(false);
  let stats = $state.raw<Stats | undefined>(undefined);

  const send = serial(async (type: string): Promise<void> => {
    busy = true;
    failed = false;
    lastType = type;
    try {
      held = accept(held, await api.post<Snapshot>('/action', { type }));
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  });

  /** Reads the 14-day series. An answer older than the one held is ignored. */
  async function loadStats(): Promise<void> {
    try {
      stats = accept(stats ?? { epoch: '', rev: -1, days: [] }, await api.get<Stats>('/stats', { days: 14 }));
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }

  onMount(() => {
    if (canEdit) void loadStats();
  });

  // A finished round changes the counts and the series: read the series again.
  let seenRounds = untrack(() => held.completedToday);
  $effect(() => {
    const rounds = held.completedToday;
    untrack(() => {
      if (rounds !== seenRounds) {
        seenRounds = rounds;
        if (canEdit) void loadStats();
      }
    });
  });

  const points = $derived(
    (stats?.days ?? []).map((d): [number, number] => [Date.parse(`${d.date}T12:00:00Z`) / 1000, d.minutes]),
  );
</script>

<section class="focus-detail">
  <h2>{t('m.focus.detail', 'Focus timer')}</h2>
  <div class="timer">
    <Ring fraction={fraction} label={t('m.focus.ringLabel', '{time} left', { time: readout })} text={readout} />
    <div class="status">
      <p><span>{phaseText}</span>{#if paused} <span class="muted">{t('m.focus.paused', 'Paused')}</span>{/if}</p>
      <p><span>{t('m.focus.roundsToday', 'Rounds today')}</span> <span data-value>{held.completedToday}</span></p>
    </div>
  </div>

  {#if canEdit}
    <div class="controls">
      {#if held.phase === 'idle'}
        <Button data-edit busy={busy} variant="primary" onclick={() => void send('start')}>{t('m.focus.start', 'Start')}</Button>
      {:else if paused}
        <Button data-edit busy={busy} variant="primary" onclick={() => void send('resume')}>{t('m.focus.resume', 'Resume')}</Button>
      {:else}
        <Button data-edit busy={busy} onclick={() => void send('pause')}>{t('m.focus.pause', 'Pause')}</Button>
      {/if}
      {#if held.phase !== 'idle'}
        <Button data-edit busy={busy} onclick={() => void send('skip')}>{t('m.focus.skip', 'Skip')}</Button>
        <span data-edit><ConfirmButton label={t('m.focus.reset', 'Reset')} confirmLabel={t('m.focus.resetConfirm', 'Reset timer?')} disabled={busy} onconfirm={() => send('reset')} /></span>
      {/if}
    </div>
    {#if failed}<InlineError message={t('m.focus.failed', 'Could not save.')} onretry={() => send(lastType)} />{/if}

    <h3>{t('m.focus.last14', 'Focus minutes, last 14 days')}</h3>
    {#if stats}
      <Chart
        kind="bar"
        series={[{ label: t('m.focus.minutes', 'Focus minutes'), points }]}
        unit=" min"
        height={120}
        {locale}
        {timeZone}
        ariaLabel={t('m.focus.chart', 'Focus minutes per day, last 14 days')}
      />
    {/if}
    {#if loadFailed}<InlineError message={t('m.focus.loadFailed', 'Could not load the saved data.')} onretry={loadStats} />{/if}
  {/if}
</section>

<style>
  .focus-detail {
    container-type: inline-size;
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg);
  }
  h2,
  h3,
  p {
    margin: 0;
  }
  h2 {
    font-size: 1.1rem;
  }
  h3 {
    font-size: 0.95rem;
    font-weight: 600;
  }
  .timer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 1rem;
  }
  .status {
    display: grid;
    gap: 0.35rem;
  }
  .muted {
    color: var(--db-muted);
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
