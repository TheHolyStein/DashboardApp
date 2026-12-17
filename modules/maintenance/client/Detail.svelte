<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import type { HistoryList, Snapshot, TaskList, Unit, WireTask } from '../manifest.js';
  import { areaLabel, dueWords, everyWords, formatDay, formatMoney, parseCents } from './format.js';

  let { data, level, api, t, locale }: DetailProps<Snapshot> = $props();

  const canEdit = $derived(level === 'edit');
  const KNOWN = ['home', 'car', 'garden', 'other'];

  let list = $state.raw<TaskList | null>(null);
  let loaded = $state(false);
  let failed = $state(false);
  let busy = $state(false);

  const suggestions: Array<{ title: string; area: string; every: number; unit: Unit }> = $derived([
    { title: t('m.maintenance.suggest.smoke', 'Test smoke detectors'), area: 'home', every: 1, unit: 'year' },
    { title: t('m.maintenance.suggest.filter', 'Replace water filter'), area: 'home', every: 6, unit: 'month' },
    { title: t('m.maintenance.suggest.tyres', 'Change tyres'), area: 'car', every: 6, unit: 'month' },
    { title: t('m.maintenance.suggest.kettle', 'Descale kettle'), area: 'home', every: 2, unit: 'month' },
  ]);

  async function load(): Promise<void> {
    try {
      list = await api.get<TaskList>('/tasks');
      failed = false;
    } catch {
      failed = true;
    } finally {
      loaded = true;
    }
  }
  onMount(() => void load());
  // A pushed snapshot change (another user, the reminder job) reloads the open list and history.
  let seen: Snapshot | undefined = untrack(() => data);
  $effect(() => {
    const next = data;
    untrack(() => {
      if (next === seen) return;
      seen = next;
      void load();
      if (historyFor) void loadHistory(historyFor);
    });
  });

  // Writes run one after another; each answer is the fresh task list.
  let lastAction: (() => Promise<void>) | null = null;
  const retry = async (): Promise<void> => {
    if (lastAction) await lastAction();
    else await load();
  };
  const run = serial(async (action: () => Promise<TaskList | undefined>): Promise<boolean> => {
    busy = true;
    try {
      const res = await action();
      if (res) list = res;
      else await load();
      failed = false;
      return true;
    } catch {
      failed = true;
      return false;
    } finally {
      busy = false;
    }
  });
  const act = async (action: () => Promise<TaskList | undefined>): Promise<boolean> => {
    lastAction = async () => void (await run(action));
    return run(action);
  };

  // ---- editor (add / edit) ----
  interface Draft {
    id: string | null;
    title: string;
    areaSel: string;
    areaCustom: string;
    every: number;
    unit: Unit;
    lastDone: string;
    origLastDone: string;
    remind: string;
    notes: string;
  }
  let draft = $state<Draft | null>(null);
  let draftError = $state('');

  function startNew(): void {
    draftError = '';
    draft = { id: null, title: '', areaSel: 'home', areaCustom: '', every: 6, unit: 'month', lastDone: '', origLastDone: '', remind: '', notes: '' };
  }
  function startEdit(task: WireTask): void {
    draftError = '';
    const known = KNOWN.includes(task.area);
    draft = {
      id: task.id,
      title: task.title,
      areaSel: known ? task.area : 'custom',
      areaCustom: known ? '' : task.area,
      every: task.every,
      unit: task.unit,
      lastDone: task.lastDone,
      origLastDone: task.lastDone,
      remind: task.remindDays === null ? '' : String(task.remindDays),
      notes: task.notes,
    };
  }
  async function saveDraft(): Promise<void> {
    if (!draft) return;
    const d = draft;
    const area = d.areaSel === 'custom' ? d.areaCustom.trim() : d.areaSel;
    // number inputs bind number | null, not a string
    const remindRaw = String(d.remind ?? '').trim();
    const remindDays = remindRaw === '' ? null : Number(remindRaw);
    const every = Number(String(d.every ?? '').trim() === '' ? NaN : d.every);
    if (!area || !Number.isInteger(every) || (remindDays !== null && !Number.isInteger(remindDays))) {
      draftError = t('m.maintenance.invalid', 'Please check the fields.');
      return;
    }
    draftError = '';
    const body = { title: d.title, area, every, unit: d.unit, remindDays, notes: d.notes, ...(d.lastDone && d.lastDone !== d.origLastDone ? { lastDone: d.lastDone } : {}) };
    const ok = await act(() => (d.id ? api.patch<TaskList>(`/tasks/${d.id}`, body) : api.post<TaskList>('/tasks', body)));
    if (ok) draft = null;
  }
  const addSuggested = (s: { title: string; area: string; every: number; unit: Unit }): Promise<boolean> =>
    act(() => api.post<TaskList>('/tasks', { title: s.title, area: s.area, every: s.every, unit: s.unit, remindDays: 7 }));

  // ---- mark done ----
  let doneFor = $state<string | null>(null);
  let doneOn = $state('');
  let doneNote = $state('');
  let doneCost = $state('');
  let doneError = $state('');
  function startDone(id: string): void {
    doneFor = id;
    doneOn = '';
    doneNote = '';
    doneCost = '';
    doneError = '';
  }
  async function saveDone(): Promise<void> {
    if (!doneFor) return;
    const id = doneFor;
    const cost = parseCents(doneCost);
    if (cost === 'invalid') {
      doneError = t('m.maintenance.badCost', 'Enter the cost like 12.50.');
      return;
    }
    doneError = '';
    const body = { note: doneNote, costCents: cost, ...(doneOn ? { doneOn } : {}) };
    const ok = await act(() => api.post<TaskList>(`/tasks/${id}/done`, body));
    if (ok) {
      doneFor = null;
      if (historyFor === id) await loadHistory(id);
    }
  }

  // ---- history ----
  let historyFor = $state<string | null>(null);
  let history = $state.raw<HistoryList | null>(null);
  let historyFailed = $state(false);
  async function loadHistory(id: string): Promise<void> {
    try {
      history = await api.get<HistoryList>(`/tasks/${id}/history`);
      historyFailed = false;
    } catch {
      historyFailed = true;
    }
  }
  async function toggleHistory(id: string): Promise<void> {
    if (historyFor === id) {
      historyFor = null;
      return;
    }
    historyFor = id;
    history = null;
    await loadHistory(id);
  }
  async function removeEntry(entryId: string): Promise<void> {
    const id = historyFor;
    const ok = await act(async () => {
      await api.delete(`/history/${entryId}`);
      return undefined;
    });
    if (ok && id) await loadHistory(id);
  }
  const removeTask = (id: string): Promise<boolean> =>
    act(async () => {
      await api.delete(`/tasks/${id}`);
      if (historyFor === id) historyFor = null;
      return undefined;
    });
</script>

<section>
  <h2>{t('m.maintenance.detail', 'Maintenance')}</h2>

  {#if !loaded}
    <p>{t('m.maintenance.loading', 'Loading')}</p>
  {:else if list && list.tasks.length === 0 && !draft}
    <Empty text={t('m.maintenance.empty', 'No maintenance tasks yet')} />
    {#if canEdit}
      <div data-edit class="suggest">
        <p>{t('m.maintenance.suggestions', 'Quick start with a suggestion:')}</p>
        {#each suggestions as s (s.title)}
          <Button variant="ghost" size="sm" disabled={busy} onclick={() => addSuggested(s)}>{s.title}</Button>
        {/each}
      </div>
    {/if}
  {:else if list}
    <ul>
      {#each list.tasks as task (task.id)}
        {@const area = areaLabel(task.area, t)}
        <li class:overdue={task.days < 0}>
          <div class="head">
            <strong data-user>{task.title}</strong>
            <span class="meta">
              {#if area.user}<span data-user>{area.text}</span>{:else}{area.text}{/if}
              · {everyWords(task.every, task.unit, t)}
            </span>
          </div>
          <div class="meta">
            {dueWords(task.days, t)} · <span data-value>{formatDay(task.nextDue, locale)}</span>
            · {t('m.maintenance.lastDone', 'Last done')} <span data-value>{formatDay(task.lastDone, locale)}</span>
          </div>
          {#if task.notes}<p class="notes" data-user>{task.notes}</p>{/if}
          <div class="actions">
            {#if canEdit}
              <span data-edit class="actions">
                <Button size="sm" onclick={() => startDone(task.id)}>{t('m.maintenance.markDone', 'Mark done')}</Button>
                <Button size="sm" variant="ghost" onclick={() => startEdit(task)}>{t('m.maintenance.edit', 'Edit')}</Button>
                <ConfirmButton size="sm" label={t('m.maintenance.delete', 'Delete')} confirmLabel={t('m.maintenance.deleteSure', 'Delete?')} ariaLabel={t('m.maintenance.deleteTask', 'Delete task')} onconfirm={async () => void (await removeTask(task.id))} />
              </span>
            {/if}
            <Button size="sm" variant="ghost" onclick={() => toggleHistory(task.id)}>
              {historyFor === task.id ? t('m.maintenance.hideHistory', 'Hide history') : t('m.maintenance.history', 'History')}
            </Button>
          </div>

          {#if canEdit && doneFor === task.id}
            <form
              data-edit
              onsubmit={(e) => {
                e.preventDefault();
                void saveDone();
              }}
            >
              <label>{t('m.maintenance.doneOn', 'Done on')}<input type="date" bind:value={doneOn} /></label>
              <label>{t('m.maintenance.cost', 'Cost')}<input inputmode="decimal" bind:value={doneCost} placeholder="0.00" /></label>
              <label>{t('m.maintenance.note', 'Note')}<input bind:value={doneNote} maxlength="500" /></label>
              <Button type="submit" {busy}>{t('m.maintenance.saveDone', 'Log it')}</Button>
              <Button type="button" variant="ghost" onclick={() => (doneFor = null)}>{t('m.maintenance.cancel', 'Cancel')}</Button>
              {#if doneError}<InlineError message={doneError} />{/if}
            </form>
          {/if}

          {#if historyFor === task.id}
            <div class="history">
              {#if historyFailed}
                <InlineError message={t('m.maintenance.historyFailed', 'Could not load the history.')} onretry={() => loadHistory(task.id)} />
              {:else if !history}
                <p>{t('m.maintenance.loading', 'Loading')}</p>
              {:else}
                {#if history.entries.length === 0}
                  <Empty text={t('m.maintenance.noHistory', 'Nothing logged yet')} />
                {:else}
                  <ul>
                    {#each history.entries as h (h.id)}
                      <li>
                        <span data-value>{formatDay(h.doneOn, locale)}</span>
                        {#if h.doneBy}<span data-user>{h.doneBy}</span>{/if}
                        {#if h.costCents !== null}<span data-value>{formatMoney(h.costCents, locale)}</span>{/if}
                        {#if h.note}<span data-user>{h.note}</span>{/if}
                        {#if canEdit}
                          <span data-edit>
                            <ConfirmButton size="sm" label={t('m.maintenance.delete', 'Delete')} confirmLabel={t('m.maintenance.deleteSure', 'Delete?')} ariaLabel={t('m.maintenance.deleteEntry', 'Delete entry')} onconfirm={() => removeEntry(h.id)} />
                          </span>
                        {/if}
                      </li>
                    {/each}
                  </ul>
                {/if}
                {#if history.years.length > 0}
                  <p class="meta">{t('m.maintenance.costPerYear', 'Cost per year')}</p>
                  <ul>
                    {#each history.years as y (y.year)}
                      <li><span data-value>{y.year}</span> <span data-value>{formatMoney(y.cents, locale)}</span></li>
                    {/each}
                  </ul>
                {/if}
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if canEdit && loaded && list}
    {#if draft}
      <form
        data-edit
        onsubmit={(e) => {
          e.preventDefault();
          void saveDraft();
        }}
      >
        <label>{t('m.maintenance.taskTitle', 'Task')}<input bind:value={draft.title} maxlength="80" required /></label>
        <label>
          {t('m.maintenance.areaLabel', 'Area')}
          <select bind:value={draft.areaSel}>
            <option value="home">{t('m.maintenance.area.home', 'Home')}</option>
            <option value="car">{t('m.maintenance.area.car', 'Car')}</option>
            <option value="garden">{t('m.maintenance.area.garden', 'Garden')}</option>
            <option value="other">{t('m.maintenance.area.other', 'Other')}</option>
            <option value="custom">{t('m.maintenance.area.custom', 'Custom...')}</option>
          </select>
        </label>
        {#if draft.areaSel === 'custom'}
          <label>{t('m.maintenance.areaCustom', 'Custom area')}<input bind:value={draft.areaCustom} maxlength="40" required /></label>
        {/if}
        <label>{t('m.maintenance.every', 'Every')}<input type="number" min="1" max="365" bind:value={draft.every} required /></label>
        <label>
          {t('m.maintenance.unit', 'Unit')}
          <select bind:value={draft.unit}>
            <option value="day">{t('m.maintenance.unit.day', 'days')}</option>
            <option value="week">{t('m.maintenance.unit.week', 'weeks')}</option>
            <option value="month">{t('m.maintenance.unit.month', 'months')}</option>
            <option value="year">{t('m.maintenance.unit.year', 'years')}</option>
          </select>
        </label>
        <label>{t('m.maintenance.lastDone', 'Last done')}<input type="date" bind:value={draft.lastDone} /></label>
        <label>{t('m.maintenance.remind', 'Remind days before')}<input type="number" min="0" max="90" bind:value={draft.remind} /></label>
        <label>{t('m.maintenance.notes', 'Notes')}<textarea bind:value={draft.notes} maxlength="1000" rows="2"></textarea></label>
        <Button type="submit" {busy}>{t('m.maintenance.save', 'Save')}</Button>
        <Button type="button" variant="ghost" onclick={() => (draft = null)}>{t('m.maintenance.cancel', 'Cancel')}</Button>
        {#if draftError}<InlineError message={draftError} />{/if}
      </form>
    {:else}
      <div data-edit>
        <Button onclick={startNew}>{t('m.maintenance.add', 'Add task')}</Button>
      </div>
    {/if}
  {/if}
  {#if failed}<InlineError message={t('m.maintenance.failed', 'Something went wrong.')} onretry={retry} />{/if}
</section>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  section > ul > li {
    display: flex;
    flex-direction: column;
    gap: 0.3em;
    padding: 0.5em 0 0.5em 0.6em;
    border-inline-start: 3px solid transparent;
    border-bottom: 1px solid var(--db-border-color);
  }
  section > ul > li.overdue {
    border-inline-start-color: var(--db-crit);
  }
  li.overdue strong {
    text-decoration: underline;
  }
  .history li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25em 0.75em;
    align-items: baseline;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25em 0.75em;
    align-items: baseline;
  }
  .meta {
    color: var(--db-muted);
    font-size: 0.9em;
  }
  .notes,
  p {
    margin: 0;
  }
  .actions,
  .suggest {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4em;
    align-items: center;
  }
  form {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5em;
    align-items: end;
    margin-top: 0.75em;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.2em;
  }
  input,
  select,
  textarea {
    min-height: 2.25em;
  }
  @media (pointer: coarse) {
    input,
    select,
    textarea {
      min-height: 44px;
    }
  }
</style>
