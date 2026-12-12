<script lang="ts">
  // Habits tile: today's scheduled habits with a checkbox each. Without `data` it shows a loading line.
  import { untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { Empty, InlineError } from '@dash/ui';
  import type { HabitList, Settings, Snapshot } from '../manifest.js';
  import { newer, toSnapshot } from './model.js';

  let { data: pushed, level, isOwner, api, t }: TileProps<Snapshot, Settings> = $props();

  // The newest snapshot seen: a late or reordered push never overwrites newer data (see model.ts).
  let held = $state.raw<Snapshot | undefined>(untrack(() => pushed));
  $effect.pre(() => {
    const next = pushed;
    untrack(() => {
      if (next) held = newer(held, next);
    });
  });

  let busy = $state('');
  let failed = $state(false);

  const canEdit = $derived(level === 'edit' && isOwner);
  const due = $derived((held?.habits ?? []).filter((h) => h.scheduledToday));
  const doneCount = $derived(due.filter((h) => h.doneToday).length);

  /** Ticks a habit for the snapshot's local date. The answer is the owner's full list, so the tile updates at once. */
  let last: { id: string; done: boolean; box: HTMLInputElement } | null = null;
  async function retry(): Promise<void> {
    if (!last) return;
    last.box.checked = last.done;
    await toggle(last.id, last.done, last.box);
  }

  async function toggle(id: string, done: boolean, box: HTMLInputElement): Promise<void> {
    if (!held || busy !== '') return;
    last = { id, done, box };
    busy = id;
    failed = false;
    try {
      const list = await api.put<HabitList>(`/habits/${id}/check`, { date: held.date, done });
      held = newer(held, toSnapshot(list));
    } catch {
      box.checked = !done; // put the box back: the save did not happen
      failed = true;
    } finally {
      busy = '';
    }
  }
</script>

<section class="habits">
  <h3>{t('m.habits.title', 'Habits')}</h3>
  {#if held}
    {#if due.length === 0}
      <Empty text={t('m.habits.nothingToday', 'Nothing scheduled today.')} />
    {:else}
      <p class="summary"><span data-value>{doneCount}/{due.length}</span> {t('m.habits.doneToday', 'done today')}</p>
      <ul>
        {#each due as h (h.id)}
          <li>
            {#if canEdit}
              <label>
                <input
                  type="checkbox"
                  checked={h.doneToday}
                  disabled={busy !== ''}
                  data-edit
                  onchange={(e) => void toggle(h.id, e.currentTarget.checked, e.currentTarget)}
                />
                <span data-user>{h.title}</span>
              </label>
            {:else}
              <span data-user>{h.title}</span>
              <span class="state">{h.doneToday ? t('m.habits.done', 'done') : t('m.habits.open', 'open')}</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if failed}<InlineError message={t('m.habits.saveFailed', 'Could not save your change.')} onretry={retry} />{/if}
  {:else}
    <p>{t('m.habits.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .habits { height: 100%; overflow: auto; min-height: 0; color: var(--db-fg); font-family: var(--db-font-body); }
  h3 { margin: 0 0 0.25rem; font-family: var(--db-font-heading); font-size: 1rem; }
  p { margin: 0.15rem 0; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; gap: 0.4rem; padding: 0.1rem 0; }
  label { display: inline-flex; align-items: center; gap: 0.4rem; cursor: pointer; }
  .state { margin-left: auto; color: var(--db-muted); font-size: 0.85em; }
  input:disabled { cursor: progress; }
</style>
