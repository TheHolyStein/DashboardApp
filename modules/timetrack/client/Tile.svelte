<script lang="ts">
  // Timetrack tile: the running timer (counted up from its start time) and today's total, with a start/stop button.
  // The button carries data-edit, so it is not rendered at level view or on a shared page.
  import { untrack } from 'svelte';
  import { Button, InlineError, serial } from '@dash/ui';
  import type { TileProps } from '@dash/contract';
  import type { Snapshot } from '../manifest.js';
  import { useClock } from './clock.svelte.js';
  import { EMPTY_SNAPSHOT, accept, elapsedMs, hm, hms, quickProject, swatch, todayMs } from './format.js';

  let { data, level, isOwner, api, t }: TileProps<Snapshot> = $props();

  let held = $state.raw<Snapshot>(untrack(() => data ?? EMPTY_SNAPSHOT));
  $effect.pre(() => {
    const next = data;
    untrack(() => {
      if (next) held = accept(held, next);
    });
  });

  const clock = useClock(() => held.running !== null);
  const nowMs = $derived(clock.now.getTime());
  const current = $derived(held.running ? held.projects.find((p) => p.id === held.running?.projectId) : undefined);
  const quick = $derived(quickProject(held));
  const canEdit = $derived(level === 'edit' && isOwner);

  let busy = $state(false);
  let failed = $state(false);
  let again: () => Promise<void> = async () => undefined;
  const send = serial(async (run: () => Promise<Snapshot>): Promise<void> => {
    busy = true;
    failed = false;
    again = () => send(run);
    try {
      held = accept(held, await run());
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  });
  const stop = (): Promise<void> => send(() => api.post<Snapshot>('/timer/stop'));
  const start = (id: string): Promise<void> => send(() => api.post<Snapshot>('/timer/start', { projectId: id }));
</script>

<section class="tt">
  <h3>{t('m.timetrack.title', 'Timetrack')}</h3>
  {#if held.running}
    <p class="project">
      {#if current}<span class="dot" style:background={swatch(current.color)}></span>{/if}
      <span data-user>{current?.name ?? ''}</span>
    </p>
    <p class="clock"><span data-value>{hms(elapsedMs(held.running, nowMs))}</span></p>
  {:else}
    <p class="muted">{t('m.timetrack.idle', 'No timer running')}</p>
  {/if}
  <p class="muted">{t('m.timetrack.today', 'Today')} <span data-value>{hm(todayMs(held, nowMs))}</span></p>
  {#if canEdit}
    {#if held.running}
      <Button data-edit {busy} variant="primary" onclick={() => void stop()}>{t('m.timetrack.stop', 'Stop')}</Button>
    {:else if quick}
      <Button data-edit {busy} variant="primary" onclick={() => void start(quick.id)}>
        {t('m.timetrack.startProject', 'Start {name}', { name: quick.name })}
      </Button>
    {:else}
      <p class="muted">{t('m.timetrack.noProjects', 'Create a project in the detail view.')}</p>
    {/if}
  {/if}
  {#if failed}<InlineError message={t('m.timetrack.failed', 'Could not save.')} onretry={() => again()} />{/if}
</section>

<style>
  .tt {
    container-type: inline-size;
    height: 100%;
    display: grid;
    gap: 0.2rem;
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
  .project {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.9rem;
  }
  .dot {
    width: 0.7rem;
    height: 0.7rem;
    border-radius: 50%;
    flex: none;
  }
  .clock {
    font-family: var(--db-font-display, inherit);
    font-size: 1.6rem;
    font-variant-numeric: tabular-nums;
  }
  .muted {
    color: var(--db-muted);
    font-size: 0.85rem;
  }
</style>
