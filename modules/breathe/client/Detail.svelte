<script lang="ts">
  // Breathe detail: pattern picker, session runner and history. The session runs entirely in the browser; only the finished
  // session is posted (own state, level view). A shared page (isOwner false) shows the numbers read-only.
  import { onMount, untrack } from 'svelte';
  import { Button, Empty, InlineError, formatDateTime, serial } from '@dash/ui';
  import type { DetailProps } from '@dash/contract';
  import type { History, PatternId, Settings, Snapshot } from '../manifest.js';
  import { mmss, stepAt, timingOf } from './breathing.js';
  import { useClock } from './clock.svelte.js';

  let { data, settings, isOwner, api, t, locale, timeZone, close }: DetailProps<Snapshot, Settings> = $props();

  let pattern = $state<PatternId>(untrack(() => settings.pattern));
  let minutes = $state(untrack(() => settings.minutes));
  let startedAt = $state<number | null>(null);
  let failed = $state(false);
  let loadFailed = $state(false);
  let history = $state.raw<History | undefined>(undefined);
  let fresh = $state.raw<Snapshot | undefined>(undefined);

  const running = $derived(startedAt !== null);
  const clock = useClock(() => running);
  const timing = $derived(timingOf(pattern, settings));
  const total = $derived(minutes * 60);
  const elapsed = $derived(startedAt === null ? 0 : Math.max(0, (clock.now.getTime() - startedAt) / 1000));
  const step = $derived(stepAt(timing, elapsed));
  const left = $derived(Math.max(0, total - elapsed));
  const stats = $derived(fresh ?? history?.stats ?? data);

  // A pushed snapshot is newer than a held answer.
  $effect.pre(() => {
    void data;
    untrack(() => {
      fresh = undefined;
    });
  });

  const patternLabels = $derived({
    box: t('m.breathe.pattern.box', 'Box 4-4-4-4'),
    relax: t('m.breathe.pattern.relax', 'Relax 4-7-8'),
    calm: t('m.breathe.pattern.calm', 'Calm 5-5'),
    custom: t('m.breathe.pattern.custom', 'Custom'),
  } satisfies Record<PatternId, string>);
  const phaseLabels = $derived({
    inhale: t('m.breathe.phase.inhale', 'Breathe in'),
    hold: t('m.breathe.phase.hold', 'Hold'),
    exhale: t('m.breathe.phase.exhale', 'Breathe out'),
    rest: t('m.breathe.phase.rest', 'Hold empty'),
  });

  async function loadHistory(): Promise<void> {
    try {
      history = await api.get<History>('/history');
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }
  onMount(() => {
    if (isOwner) void loadHistory();
  });

  const record = serial(async (seconds: number, used: PatternId): Promise<void> => {
    failed = false;
    try {
      fresh = await api.post<Snapshot>('/sessions', { pattern: used, seconds });
      await loadHistory();
    } catch {
      failed = true;
    }
  });

  // Finish when the chosen length has passed.
  $effect(() => {
    if (startedAt !== null && elapsed >= total) {
      const seconds = total;
      startedAt = null;
      void record(seconds, untrack(() => pattern));
    }
  });

  function start(): void {
    failed = false;
    startedAt = Date.now();
  }
</script>

<section class="breathe-detail">
  <h2>{t('m.breathe.detail', 'Breathe')}</h2>

  {#if isOwner}
    <div class="stage" data-running={running}>
      <div class="circle" style:--scale={running ? 0.45 + step.scale * 0.55 : 0.45} aria-hidden="true"></div>
      <div class="readout" role="status" aria-live="off">
        {#if running}
          <span class="phase">{phaseLabels[step.phase]}</span>
          <span class="count" data-value>{step.count}</span>
          <span class="left" data-value>{mmss(left)}</span>
        {:else}
          <span class="phase">{t('m.breathe.ready', 'Ready when you are')}</span>
        {/if}
      </div>
    </div>

    {#if !running}
      <fieldset class="picker">
        <legend>{t('m.breathe.patternLegend', 'Pattern')}</legend>
        {#each Object.entries(patternLabels) as [id, label] (id)}
          <label class="choice"><input type="radio" name="pattern" value={id} bind:group={pattern} /> {label}</label>
        {/each}
      </fieldset>
      <label class="len">
        <span>{t('m.breathe.length', 'Length (minutes)')}</span>
        <input type="range" min="1" max="10" step="1" bind:value={minutes} />
        <span data-value>{minutes}</span>
      </label>
      <div class="controls">
        <Button variant="primary" onclick={start}>{t('m.breathe.begin', 'Begin')}</Button>
        <Button onclick={() => close()}>{t('m.breathe.close', 'Close')}</Button>
      </div>
    {:else}
      <div class="controls">
        <Button onclick={() => (startedAt = null)}>{t('m.breathe.stop', 'Stop')}</Button>
      </div>
    {/if}
    {#if failed}<InlineError message={t('m.breathe.failed', 'Could not save the session.')} />{/if}
  {/if}

  {#if stats}
    <p><span>{t('m.breathe.streak', 'Streak (days)')}</span> <span data-value>{stats.streak}</span></p>
    <p><span>{t('m.breathe.minutesWeek', 'Minutes this week')}</span> <span data-value>{stats.minutesWeek}</span></p>
  {/if}

  {#if isOwner}
    <h3>{t('m.breathe.history', 'History')}</h3>
    {#if history && history.sessions.length === 0}
      <Empty text={t('m.breathe.empty', 'No sessions yet.')} />
    {:else if history}
      <ul class="history">
        {#each history.sessions as s (s.id)}
          <li>
            <span data-value>{formatDateTime(s.at, { timeZone, locale, style: 'datetime' })}</span>
            <span>{patternLabels[s.pattern]}</span>
            <span data-value>{mmss(s.seconds)}</span>
          </li>
        {/each}
      </ul>
    {/if}
    {#if loadFailed}<InlineError message={t('m.breathe.loadFailed', 'Could not load the saved data.')} onretry={loadHistory} />{/if}
  {/if}
</section>

<style>
  .breathe-detail {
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
  .stage {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 14rem;
  }
  .circle {
    grid-area: 1 / 1;
    width: 12rem;
    height: 12rem;
    border-radius: 50%;
    background: var(--db-accent);
    opacity: 0.35;
    transform: scale(var(--scale, 0.45));
    transition: transform 0.12s linear;
  }
  .readout {
    grid-area: 1 / 1;
    display: grid;
    justify-items: center;
    text-align: center;
  }
  .phase {
    font-weight: 600;
  }
  .count {
    font-size: 2rem;
  }
  .left {
    color: var(--db-muted);
    font-size: 0.85rem;
  }
  .picker {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    border: 0;
    padding: 0;
    margin: 0;
  }
  .choice,
  .len {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2rem;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .history {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
    font-size: 0.9rem;
  }
  .history li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
  }
  @media (pointer: coarse) {
    .choice,
    .len {
      min-height: 44px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .circle {
      transform: none;
      transition: none;
      opacity: 0.2;
    }
  }
</style>
