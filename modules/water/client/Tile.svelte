<script lang="ts">
  // Water tile: today's progress ring plus quick-add buttons (owner, edit). The pushed snapshot is public (stamp and
  // date only); the owner's amounts come from the caller-scoped GET /overview, refetched when the stamp changes.
  // A viewer of a shared page sees a neutral state.
  import { onMount, untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { Button, Empty, InlineError, serial } from '@dash/ui';
  import type { Overview, Settings, Snapshot } from '../manifest.js';
  import { formatMl, fraction, isCurrent, newer } from './model.js';
  import Ring from './Ring.svelte';

  let { data, level, isOwner, api, t, locale }: TileProps<Snapshot, Settings> = $props();

  let held = $state.raw<Overview | undefined>();
  let failed = $state(false);
  let loadFailed = $state(false);
  const canEdit = $derived(level === 'edit' && isOwner);
  const frac = $derived(held ? fraction(held.totalMl, held.goalMl) : 0);

  async function load(): Promise<void> {
    if (!isOwner) return;
    try {
      const o = await api.get<Overview>('/overview');
      held = newer(held, o);
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }

  onMount(() => {
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  });

  // A pushed stamp that is newer than what we hold (another device, midnight, prefs) means: read again.
  $effect(() => {
    const next = data;
    untrack(() => {
      if (next && isOwner && !isCurrent(held, next)) void load();
    });
  });

  /** serial(): taps run one after another, so each answer is the overview after all earlier taps. */
  const send = serial(async (run: () => Promise<Overview>): Promise<void> => {
    failed = false;
    try {
      held = newer(held, await run());
    } catch {
      failed = true;
    }
  });
  const add = (ml: number): Promise<void> => send(() => api.post<Overview>('/entries', { ml }));
  const undo = (): Promise<void> => send(() => api.delete<Overview>('/entries/last'));
</script>

<section class="water">
  <h3>{t('m.water.title', 'Water')}</h3>
  {#if held && isOwner}
    <div class="body">
      <Ring
        fraction={frac}
        label={t('m.water.ringLabel', 'Water today: {drunk} of {goal}', {
          drunk: formatMl(held.totalMl, locale),
          goal: formatMl(held.goalMl, locale),
        })}
        text={formatMl(held.totalMl, locale)}
      />
      <p class="meta">
        <span data-value>{formatMl(held.goalMl, locale)}</span>
        {#if held.streak > 0}
          · <span data-value>{held.streak}</span> {t('m.water.streakDays', 'day streak')}
        {/if}
      </p>
    </div>
    {#if canEdit}
      <div class="actions" data-edit>
        {#each held.sizes as ml (ml)}
          <Button size="sm" data-edit onclick={() => void add(ml)}>
            <span data-value>+{ml}</span>
          </Button>
        {/each}
        {#if held.canUndo}
          <Button size="sm" variant="ghost" data-edit onclick={() => void undo()}>{t('m.water.undo', 'Undo')}</Button>
        {/if}
      </div>
    {/if}
    {#if failed}<InlineError message={t('m.water.saveFailed', 'Could not save your change.')} />{/if}
  {:else if !isOwner}
    <Empty text={t('m.water.private', 'Hydration is private to its owner.')} />
  {:else if loadFailed}
    <InlineError message={t('m.water.loadFailed', 'Could not load your water data.')} onretry={load} />
  {:else}
    <p>{t('m.water.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .water { height: 100%; overflow: auto; min-height: 0; color: var(--db-fg); font-family: var(--db-font-body); display: flex; flex-direction: column; gap: 0.3rem; }
  h3 { margin: 0; font-family: var(--db-font-heading); font-size: 1rem; }
  .body { display: flex; flex-direction: column; align-items: center; gap: 0.2rem; }
  .meta { margin: 0; color: var(--db-muted); font-size: 0.85em; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.3rem; justify-content: center; }
</style>
