<script lang="ts">
  // Habits detail: per habit the streaks, a 12-week heatmap, the last seven days to tick, and (owner, edit) a form to add
  // a habit and archive one. A viewer of someone else's page (isOwner false) sees the owner's snapshot, read-only.
  import type { DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import type { HabitList, HabitView, Settings, Snapshot } from '../manifest.js';
  import { lastDays, WEEK_LABEL_DATES, weekdayLabel } from './model.js';

  let { data: pushed, level, isOwner, api, t, locale, close }: DetailProps<Snapshot, Settings> = $props();

  let list = $state.raw<HabitList | undefined>(undefined);
  let loadFailed = $state(false);
  let busy = $state(false);
  let failed = $state(false);
  let title = $state('');
  // Monday-first, matching the bits of days_mask (bit 0 = Monday).
  let days = $state<boolean[]>([true, true, true, true, true, true, true]);

  const canEdit = $derived(level === 'edit' && isOwner);
  const active = $derived((list?.habits ?? []).filter((h) => !h.archived));

  // Only the owner's own list is caller-scoped; on a shared page the snapshot is all we show.
  $effect(() => {
    if (!isOwner) return;
    let alive = true;
    void api.get<HabitList>('/habits').then(
      (res) => {
        if (alive) {
          list = res;
          loadFailed = false;
        }
      },
      () => {
        if (alive) loadFailed = true;
      },
    );
    return () => {
      alive = false;
    };
  });

  // Requests run one after another, so each answer is the list after all earlier changes.
  let lastWork = $state<(() => Promise<HabitList>) | null>(null);
  const send = serial(async (work: () => Promise<HabitList>): Promise<void> => {
    lastWork = work;
    busy = true;
    failed = false;
    try {
      list = await work();
    } catch {
      failed = true; // a svelte:boundary does not catch async errors: handle your own rejections
    } finally {
      busy = false;
    }
  });

  function check(id: string, date: string, done: boolean): void {
    void send(() => api.put<HabitList>(`/habits/${id}/check`, { date, done }));
  }

  function archive(h: HabitView): void {
    void send(() => api.patch<HabitList>(`/habits/${h.id}`, { archived: true }));
  }

  function add(event: SubmitEvent): void {
    event.preventDefault();
    const name = title.trim();
    const mask = days.reduce((m, on, i) => (on ? m | (1 << i) : m), 0);
    if (name === '' || mask === 0) {
      lastWork = null;
      failed = true;
      return;
    }
    void send(async () => {
      const res = await api.post<HabitList>('/habits', { title: name, daysMask: mask });
      title = '';
      return res;
    });
  }

  const retry = async (): Promise<void> => {
    if (lastWork) await send(lastWork);
  };

  const doneIn12Weeks = (h: HabitView): number => h.heatmap.filter((c) => c.done).length;
</script>

<section class="detail">
  <h2>{t('m.habits.detail', 'Habits')}</h2>

  {#if !isOwner}
    {#if pushed}
      <ul class="plain">
        {#each pushed.habits as h (h.id)}
          <li>
            <span data-user>{h.title}</span>
            <span data-value>{h.current}</span> {t('m.habits.current', 'day streak')}
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('m.habits.loading', 'Loading')}</p>
    {/if}
  {:else if list}
    {#each active as h (h.id)}
      <article class="habit">
        <h3><span data-user>{h.title}</span></h3>
        <p>
          <span data-value>{h.current}</span> {t('m.habits.current', 'day streak')}
          · <span data-value>{h.best}</span> {t('m.habits.best', 'best')}
          · <span data-value>{doneIn12Weeks(h)}</span> {t('m.habits.doneIn12Weeks', 'done in 12 weeks')}
        </p>

        <div class="heat" role="img" aria-label={t('m.habits.heatLabel', 'Last 12 weeks: filled days are done, outlined days were missed')}>
          {#each h.heatmap as c (c.date)}
            <span class="cell" class:done={c.done} class:missed={c.scheduled && !c.done} class:off={!c.scheduled}></span>
          {/each}
        </div>

        {#if canEdit}
          <div class="week">
            {#each lastDays(list.date, 7) as date (date)}
              {@const cell = h.heatmap.find((c) => c.date === date)}
              <label class:off={!cell?.scheduled}>
                <span data-value>{weekdayLabel(date, locale)}</span>
                <input
                  type="checkbox"
                  checked={cell?.done === true}
                  disabled={busy || !cell?.scheduled}
                  data-edit
                  onchange={(e) => check(h.id, date, e.currentTarget.checked)}
                />
              </label>
            {/each}
          </div>
          <ConfirmButton label={t('m.habits.archive', 'Archive')} confirmLabel={t('m.habits.archiveSure', 'Archive habit?')} variant="ghost" disabled={busy} onconfirm={() => archive(h)} />
        {/if}
      </article>
    {:else}
      <Empty text={t('m.habits.none', 'No habits yet.')} />
    {/each}

    {#if canEdit}
      <form class="add" onsubmit={add}>
        <label>{t('m.habits.newLabel', 'New habit')}<input bind:value={title} maxlength="60" required data-edit /></label>
        <fieldset>
          <legend>{t('m.habits.days', 'Days')}</legend>
          {#each WEEK_LABEL_DATES as d, i (d)}
            <label>
              <input type="checkbox" checked={days[i] === true} onchange={(e) => (days[i] = e.currentTarget.checked)} data-edit />
              <span data-value>{weekdayLabel(d, locale)}</span>
            </label>
          {/each}
        </fieldset>
        <Button type="submit" busy={busy} data-edit>{t('m.habits.add', 'Add')}</Button>
      </form>
    {/if}
  {:else if loadFailed}
    <InlineError message={t('m.habits.loadFailed', 'Could not load your habits.')} />
  {:else}
    <p>{t('m.habits.loading', 'Loading')}</p>
  {/if}

  {#if failed}<InlineError message={t('m.habits.saveFailed', 'Could not save your change.')} {...lastWork ? { onretry: retry } : {}} />{/if}
  <Button onclick={() => close()}>{t('m.habits.close', 'Close')}</Button>
</section>

<style>
  .detail { color: var(--db-fg); font-family: var(--db-font-body); display: grid; gap: 0.6rem; }
  h2 { margin: 0; font-family: var(--db-font-heading); font-size: 1.1rem; }
  h3 { margin: 0; font-size: 1rem; }
  p { margin: 0.2rem 0; }
  ul.plain { list-style: none; margin: 0; padding: 0; }
  .habit { display: grid; gap: 0.4rem; padding-bottom: 0.6rem; border-bottom: 1px solid var(--db-border-color, #c9ced6); }
  .heat {
    display: grid;
    grid-template-rows: repeat(7, 0.7rem);
    grid-auto-flow: column;
    grid-auto-columns: 0.7rem;
    gap: 3px;
    max-width: max-content;
  }
  .cell { border-radius: 2px; border: 1px solid var(--db-border-color, #c9ced6); }
  .cell.done { background: var(--db-accent); border-color: var(--db-accent); }
  .cell.missed { background: var(--db-surface-2, #eef0f4); }
  .cell.off { border-color: transparent; }
  .week { display: flex; flex-wrap: wrap; gap: 0.6rem; }
  .week label { display: inline-flex; flex-direction: column; align-items: center; gap: 0.2rem; }
  .week label.off { opacity: 0.5; }
  .add { display: grid; gap: 0.5rem; }
  .add label { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; }
  fieldset { display: flex; flex-wrap: wrap; gap: 0.5rem; border: 1px solid var(--db-border-color, #c9ced6); border-radius: var(--db-radius, 8px); }
</style>
