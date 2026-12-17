<script lang="ts">
  // Timetrack tile: the running timer (counted up from its start time) and today's total, with a start/stop button.
  // The button carries data-edit, so it is not rendered at level view or on a shared page.
  import { onMount, untrack } from 'svelte';
  import { Button, InlineError, serial } from '@dash/ui';
  import type { TileProps } from '@dash/contract';
  import type { Snapshot, State } from '../manifest.js';
  import { useClock } from './clock.svelte.js';
  import { EMPTY_STATE, accept, elapsedMs, hm, hms, overlong, quickProject, swatch, todayMs } from './format.js';

  let { data, level, isOwner, api, t }: TileProps<Snapshot> = $props();

  // The pushed snapshot is public (rev + running yes/no). The owner's private state (projects, times) is read from
  // `GET /state` at mount and whenever the pushed rev differs from the held one. Others see a neutral state.
  let held = $state.raw<State>(EMPTY_STATE);
  let loadFailed = $state(false);
  async function load(): Promise<void> {
    if (!isOwner) return;
    try {
      held = accept(held, await api.get<State>('/state'));
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }
  onMount(() => void load());
  $effect(() => {
    const next = data;
    untrack(() => {
      if (next && (next.epoch !== held.epoch || next.rev > held.rev)) void load();
    });
  });

  const clock = useClock(() => held.running !== null);
  const nowMs = $derived(clock.now.getTime());
  const current = $derived(held.running ? held.projects.find((p) => p.id === held.running?.projectId) : undefined);
  const quick = $derived(quickProject(held));
  const canEdit = $derived(level === 'edit' && isOwner);

  let busy = $state(false);
  let failed = $state(false);
  let capped = $state(false);
  let again: () => Promise<void> = async () => undefined;
  const send = serial(async (run: () => Promise<State>): Promise<void> => {
    busy = true;
    failed = false;
    capped = false;
    again = () => send(run);
    try {
      const res = await run();
      held = accept(held, res);
      capped = res.capped === true;
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  });
  const stop = (): Promise<void> => send(() => api.post<State>('/timer/stop'));
  const start = (id: string): Promise<void> => send(() => api.post<State>('/timer/start', { projectId: id }));
</script>

<section class="tt">
  <h3>{t('m.timetrack.title', 'Timetrack')}</h3>
  {#if !isOwner}
    <p class="muted">{data?.running ? t('m.timetrack.runningShared', 'A timer is running') : t('m.timetrack.idle', 'No timer running')}</p>
  {:else if held.running}
    <p class="project">
      {#if current}<span class="dot" style:background={swatch(current.color)}></span>{/if}
      <span data-user>{current?.name ?? ''}</span>
    </p>
    <p class="clock"><span data-value>{hms(elapsedMs(held.running, nowMs))}</span></p>
  {:else}
    <p class="muted">{t('m.timetrack.idle', 'No timer running')}</p>
  {/if}
  {#if isOwner}<p class="muted">{t('m.timetrack.today', 'Today')} <span data-value>{hm(todayMs(held, nowMs))}</span></p>{/if}
  {#if overlong(held.running, nowMs)}<p class="muted">{t('m.timetrack.overlong', 'Running for over 24 hours. The entry is cut at 24 hours when you stop it.')}</p>{/if}
  {#if capped}<p class="muted">{t('m.timetrack.capped', 'The forgotten timer was cut at 24 hours. Edit the entry if needed.')}</p>{/if}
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
  {#if loadFailed}<InlineError message={t('m.timetrack.loadFailed', 'Could not load the data.')} onretry={load} />{/if}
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
