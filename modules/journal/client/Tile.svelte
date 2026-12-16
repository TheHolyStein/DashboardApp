<script lang="ts">
  // Journal tile. The pushed snapshot is public (date + prompt number); the owner's own entry data comes from a
  // caller-scoped GET. A viewer of a shared page sees the prompt only, never anything private.
  import { onMount, untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { InlineError } from '@dash/ui';
  import type { Overview, Snapshot } from '../manifest.js';
  import { prompts } from './prompts.js';

  let { data, api, t, isOwner, size }: TileProps<Snapshot> = $props();

  let overview = $state.raw<Overview | undefined>();
  let failed = $state(false);

  async function load(): Promise<void> {
    if (!isOwner) return;
    try {
      overview = await api.get<Overview>('/overview');
      failed = false;
    } catch {
      failed = true;
    }
  }

  onMount(() => {
    void load();
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  });

  // A new local day (pushed date) means a new prompt, streak and week: read them again.
  let seenDate = untrack(() => data?.date);
  $effect(() => {
    const date = data?.date;
    untrack(() => {
      if (date !== seenDate) {
        seenDate = date;
        void load();
      }
    });
  });

  const promptText = $derived(data ? (prompts(t)[data.promptIndex] ?? '') : '');
  const week = $derived(overview?.week ?? []);
  const compact = $derived(size.h < 2);
</script>

<section class="journal">
  <h3>{t('m.journal.title', 'Journal')}</h3>
  {#if data}
    {#if !compact}<p class="prompt">{promptText}</p>{/if}
    {#if isOwner}
      {#if overview}
        <p class="status">
          <span>{overview.today ? t('m.journal.written', 'Written today') : t('m.journal.notWritten', 'Not written yet')}</span>
          <span class="streak"><span data-value>{overview.streak}</span> {t('m.journal.streakDays', 'day streak')}</span>
        </p>
        <ul class="dots" aria-label={t('m.journal.last7', 'Mood of the last 7 days')}>
          {#each week as d (d.date)}
            <li>
              <span class="dot" data-level={d.mood ?? 0} data-value></span>
              <span class="sr" data-value>{d.mood === null ? '-' : d.mood}</span>
            </li>
          {/each}
        </ul>
      {:else if !failed}
        <p>{t('m.journal.loading', 'Loading')}</p>
      {/if}
      {#if failed}<InlineError message={t('m.journal.loadFailed', 'Could not load your journal.')} onretry={load} />{/if}
    {:else}
      <p class="muted">{t('m.journal.private', 'This journal is private.')}</p>
    {/if}
  {:else}
    <p>{t('m.journal.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .journal { height: 100%; overflow: auto; min-height: 0; color: var(--db-fg); font-family: var(--db-font-body); }
  h3 { margin: 0 0 0.25rem; font-family: var(--db-font-heading); font-size: 1rem; }
  p { margin: 0.15rem 0; }
  .prompt { font-style: italic; }
  .status { display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: baseline; }
  .streak, .muted { color: var(--db-muted); font-size: 0.9em; }
  .dots { list-style: none; display: flex; gap: 0.4rem; margin: 0.3rem 0 0; padding: 0; }
  .dot { display: block; width: 0.8rem; height: 0.8rem; border-radius: 50%; border: 2px solid var(--db-accent); box-sizing: border-box; }
  .dot[data-level='1'] { background: color-mix(in srgb, var(--db-accent) 20%, transparent); }
  .dot[data-level='2'] { background: color-mix(in srgb, var(--db-accent) 40%, transparent); }
  .dot[data-level='3'] { background: color-mix(in srgb, var(--db-accent) 60%, transparent); }
  .dot[data-level='4'] { background: color-mix(in srgb, var(--db-accent) 80%, transparent); }
  .dot[data-level='5'] { background: var(--db-accent); }
  .dot[data-level='0'] { border-style: dashed; opacity: 0.5; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  li { position: relative; }
</style>
