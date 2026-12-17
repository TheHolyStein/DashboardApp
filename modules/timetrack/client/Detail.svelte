<script lang="ts">
  // Timetrack detail: running timer, projects with today/week totals, 14-day chart of total hours and per-project totals, entries, CSV export.
  // Every control carries data-edit and is rendered only for the owner at level edit.
  import { onMount, untrack } from 'svelte';
  import { Button, Chart, ConfirmButton, Empty, InlineError, formatDateTime, serial } from '@dash/ui';
  import type { DetailProps } from '@dash/contract';
  import { COLORS, type Color, type Entry, type Overview, type Snapshot, type State } from '../manifest.js';
  import EntryForm, { type Values } from './EntryForm.svelte';
  import { projectTotals, totalPoints } from './chart.js';
  import { useClock } from './clock.svelte.js';
  import { EMPTY_STATE, accept, elapsedMs, hm, hms, overlong, swatch, todayMs } from './format.js';

  let { data, level, isOwner, api, t, locale, timeZone }: DetailProps<Snapshot> = $props();

  // The pushed snapshot is public; the owner's private state comes from `GET /state` (see Tile).
  let held = $state.raw<State>(EMPTY_STATE);

  const clock = useClock(() => held.running !== null);
  const nowMs = $derived(clock.now.getTime());
  const canEdit = $derived(level === 'edit' && isOwner);

  let overview = $state.raw<Overview | undefined>(undefined);
  let loadFailed = $state(false);
  let busy = $state(false);
  let failed = $state(false);
  let overlap = $state(false);
  let capped = $state(false);
  let again: () => Promise<void> = async () => undefined;

  async function load(): Promise<void> {
    if (!isOwner) return;
    try {
      overview = await api.get<Overview>('/overview');
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }
  async function loadState(): Promise<void> {
    if (!isOwner) return;
    try {
      held = accept(held, await api.get<State>('/state'));
    } catch {
      loadFailed = true;
    }
  }
  const reload = (): Promise<void> => Promise.all([loadState(), load()]).then(() => undefined);
  onMount(() => void reload());
  // Another device changed something (the pushed rev moved): read everything again.
  $effect(() => {
    const next = data;
    untrack(() => {
      if (next && (next.epoch !== held.epoch || next.rev > held.rev)) void reload();
    });
  });

  /** Runs one change; a snapshot answer is kept (newest wins), then the totals are read again. */
  const act = serial(async (run: () => Promise<unknown>): Promise<boolean> => {
    busy = true;
    failed = false;
    overlap = false;
    capped = false;
    again = async () => void (await act(run));
    try {
      const res = await run();
      if (res && typeof res === 'object' && 'epoch' in res) {
        held = accept(held, res as State);
        capped = (res as State).capped === true;
      }
      await reload();
      return true;
    } catch (err) {
      overlap = (err as { code?: string }).code === 'conflict';
      failed = true;
      return false;
    } finally {
      busy = false;
    }
  });

  const projects = $derived(overview?.projects ?? held.projects);
  const names = $derived(new Map(projects.map((p) => [p.id, p.name])));
  const colors = $derived(new Map(projects.map((p) => [p.id, p.color])));
  const active = $derived(projects.filter((p) => !p.archived));
  const runningProject = $derived(projects.find((p) => p.id === held.running?.projectId));

  // Today's and the week's totals grow with the running timer; the overview was read at `asOf`.
  const extra = $derived(
    overview && held.running ? Math.max(0, nowMs - Math.max(Date.parse(overview.asOf), Date.parse(held.running.startedAt))) : 0,
  );
  const growing = (id: string): number => (held.running?.projectId === id ? extra : 0);

  const points = $derived(overview ? totalPoints(overview.days) : []);
  const perProject = $derived(overview ? projectTotals(overview.days) : []);

  let newName = $state('');
  let newColor = $state<Color>('accent');
  let renaming = $state<string | undefined>();
  let renameText = $state('');
  let editing = $state<string | undefined>();
  let adding = $state(false);

  const colorLabels = $derived<Record<Color, string>>({
    accent: t('m.timetrack.color.accent', 'Accent'),
    'accent-2': t('m.timetrack.color.accent2', 'Accent 2'),
    ok: t('m.timetrack.color.ok', 'Green'),
    warn: t('m.timetrack.color.warn', 'Amber'),
    crit: t('m.timetrack.color.crit', 'Red'),
    muted: t('m.timetrack.color.muted', 'Grey'),
  });

  async function addProject(): Promise<void> {
    const name = newName.trim();
    if (!name) return;
    if (await act(() => api.post('/projects', { name, color: newColor }))) newName = '';
  }

  async function saveEntry(id: string | undefined, v: Values): Promise<void> {
    let body: Record<string, string> = { projectId: v.projectId, start: v.start, end: v.end, note: v.note };
    if (id) {
      // Only changed fields go to the server: an untouched start or end keeps its exact time (no truncation to the minute).
      const entry = overview?.entries.find((e) => e.id === id);
      const before = entry ? valuesOf(entry) : undefined;
      const open = entry?.end === null;
      body = Object.fromEntries(
        Object.entries(body).filter(([k, val]) => !(open && k === 'end') && (!before || before[k as keyof Values] !== val)),
      );
      if (Object.keys(body).length === 0) {
        editing = undefined;
        return;
      }
    }
    const ok = await act(() => (id ? api.patch(`/entries/${id}`, body) : api.post('/entries', body)));
    if (ok) {
      editing = undefined;
      adding = false;
    }
  }

  const when = (e: Entry): string => {
    const start = formatDateTime(e.start, { timeZone, locale, style: 'datetime' });
    return e.end ? `${start} - ${formatDateTime(e.end, { timeZone, locale, style: 'time' })}` : start;
  };
  const length = (e: Entry): number => (e.end ? Date.parse(e.end) - Date.parse(e.start) : elapsedMs({ entryId: e.id, projectId: e.projectId, startedAt: e.start }, nowMs));
  const valuesOf = (e: Entry): Values => ({ projectId: e.projectId, start: e.startLocal, end: e.endLocal ?? '', note: e.note });
</script>

<section class="tt-detail">
  <h2>{t('m.timetrack.detail', 'Time tracking')}</h2>

  <div class="now">
    {#if !isOwner}
      <p class="muted">{data?.running ? t('m.timetrack.runningShared', 'A timer is running') : t('m.timetrack.idle', 'No timer running')}</p>
    {:else if held.running}
      <p class="project">
        {#if runningProject}<span class="dot" style:background={swatch(runningProject.color)}></span>{/if}
        <span data-user>{runningProject?.name ?? ''}</span>
        <span class="clock" data-value>{hms(elapsedMs(held.running, nowMs))}</span>
      </p>
      {#if canEdit}<Button data-edit {busy} variant="primary" onclick={() => void act(() => api.post('/timer/stop'))}>{t('m.timetrack.stop', 'Stop')}</Button>{/if}
    {:else}
      <p class="muted">{t('m.timetrack.idle', 'No timer running')}</p>
    {/if}
  </div>
  {#if isOwner}<p>
    <span>{t('m.timetrack.today', 'Today')}</span> <span data-value>{hm(overview ? overview.todayTotal + extra : todayMs(held, nowMs))}</span>
    {#if overview}
      <span class="muted">{t('m.timetrack.week', 'This week')}</span> <span data-value>{hm(overview.weekTotal + extra)}</span>
    {/if}
  </p>{/if}
  {#if overlong(held.running, nowMs)}<p class="muted">{t('m.timetrack.overlong', 'Running for over 24 hours. The entry is cut at 24 hours when you stop it.')}</p>{/if}
  {#if capped}<p class="muted">{t('m.timetrack.capped', 'The forgotten timer was cut at 24 hours. Edit the entry if needed.')}</p>{/if}
  {#if failed}<InlineError message={overlap ? t('m.timetrack.overlap', 'This overlaps another entry.') : t('m.timetrack.failed', 'Could not save.')} onretry={() => again()} />{/if}
  {#if loadFailed}<InlineError message={t('m.timetrack.loadFailed', 'Could not load the data.')} onretry={load} />{/if}

  {#if isOwner}
    <h3>{t('m.timetrack.projects', 'Projects')}</h3>
    {#if projects.length === 0}
      <Empty text={t('m.timetrack.noProjectsYet', 'No projects yet.')} />
    {:else}
      <ul class="projects">
        {#each projects as p (p.id)}
          <li class:archived={p.archived}>
            <span class="dot" style:background={swatch(p.color)}></span>
            {#if renaming === p.id}
              <form
                class="inline"
                data-edit
                onsubmit={(e) => {
                  e.preventDefault();
                  const name = renameText.trim();
                  if (name) void act(() => api.patch(`/projects/${p.id}`, { name })).then(() => (renaming = undefined));
                }}
              >
                <input bind:value={renameText} maxlength="40" required aria-label={t('m.timetrack.name', 'Name')} />
                <Button type="submit" size="sm" variant="primary">{t('m.timetrack.save', 'Save')}</Button>
                <Button type="button" size="sm" onclick={() => (renaming = undefined)}>{t('m.timetrack.cancel', 'Cancel')}</Button>
              </form>
            {:else}
              <span class="name" data-user>{p.name}</span>
              <span class="totals muted">
                <span data-value>{hm((overview?.today[p.id] ?? 0) + growing(p.id))}</span> /
                <span data-value>{hm((overview?.week[p.id] ?? 0) + growing(p.id))}</span>
              </span>
              {#if canEdit}
                <span class="actions" data-edit>
                  {#if !p.archived && held.running?.projectId !== p.id}
                    <Button size="sm" {busy} variant="primary" onclick={() => void act(() => api.post('/timer/start', { projectId: p.id }))}>
                      {held.running ? t('m.timetrack.switch', 'Switch') : t('m.timetrack.start', 'Start')}
                    </Button>
                  {/if}
                  <Button size="sm" onclick={() => { renaming = p.id; renameText = p.name; }}>{t('m.timetrack.rename', 'Rename')}</Button>
                  <Button size="sm" {busy} onclick={() => void act(() => api.patch(`/projects/${p.id}`, { archived: !p.archived }))}>
                    {p.archived ? t('m.timetrack.unarchive', 'Unarchive') : t('m.timetrack.archive', 'Archive')}
                  </Button>
                  <ConfirmButton
                    size="sm"
                    label={t('m.timetrack.delete', 'Delete')}
                    confirmLabel={t('m.timetrack.deleteProject', 'Delete project and its entries?')}
                    disabled={busy}
                    onconfirm={() => void act(() => api.delete(`/projects/${p.id}`))}
                  />
                </span>
              {/if}
            {/if}
          </li>
        {/each}
      </ul>
      <p class="muted legend">{t('m.timetrack.totalsLegend', 'Today / this week')}</p>
    {/if}
    {#if canEdit}
      <form
        class="inline"
        data-edit
        onsubmit={(e) => {
          e.preventDefault();
          void addProject();
        }}
      >
        <input bind:value={newName} maxlength="40" required placeholder={t('m.timetrack.newProject', 'New project')} aria-label={t('m.timetrack.newProject', 'New project')} />
        <select bind:value={newColor} aria-label={t('m.timetrack.colour', 'Colour')}>
          {#each COLORS as c (c)}<option value={c}>{colorLabels[c]}</option>{/each}
        </select>
        <Button type="submit" {busy}>{t('m.timetrack.addProject', 'Add project')}</Button>
      </form>
    {/if}

    <h3>{t('m.timetrack.last14', 'Hours per day, last 14 days')}</h3>
    {#if overview}
      <Chart kind="bar" series={[{ label: t('m.timetrack.totalHours', 'Total hours'), points }]} unit=" h" height={140} {locale} {timeZone} ariaLabel={t('m.timetrack.chart', 'Total hours per day, last 14 days')} />
      {#if perProject.length > 0}
        <h3>{t('m.timetrack.perProject', 'Per project, last 14 days')}</h3>
        <ul class="per-project">
          {#each perProject as row (row.id)}
            <li>
              <span class="dot" style:background={swatch(colors.get(row.id) ?? 'muted')}></span>
              <span class="name" data-user>{names.get(row.id) ?? ''}</span>
              <span data-value>{hm(row.ms)}</span>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}

    <h3>{t('m.timetrack.entries', 'Entries')}</h3>
    {#if canEdit}
      <div data-edit>
        {#if adding}
          <EntryForm projects={active} {busy} {t} onsubmit={(v) => void saveEntry(undefined, v)} oncancel={() => (adding = false)} />
        {:else if active.length > 0}
          <Button onclick={() => (adding = true)}>{t('m.timetrack.addEntry', 'Add entry')}</Button>
        {/if}
      </div>
    {/if}
    {#if overview && overview.entries.length === 0}
      <Empty text={t('m.timetrack.noEntries', 'No entries yet.')} />
    {/if}
    <ul class="entries">
      {#each overview?.entries ?? [] as e (e.id)}
        <li>
          {#if editing === e.id && canEdit}
            <div data-edit>
              <EntryForm
                open={e.end === null}
                projects={projects.filter((p) => !p.archived || p.id === e.projectId)}
                initial={valuesOf(e)}
                {busy}
                {t}
                onsubmit={(v) => void saveEntry(e.id, v)}
                oncancel={() => (editing = undefined)}
              />
            </div>
          {:else}
            <span class="dot" style:background={swatch(colors.get(e.projectId) ?? 'muted')}></span>
            <span class="name" data-user>{names.get(e.projectId) ?? ''}</span>
            <span class="muted" data-value>{when(e)}</span>
            <span data-value>{hm(length(e))}</span>
            {#if e.note}<span class="muted" data-user>{e.note}</span>{/if}
            {#if canEdit}
              <span class="actions" data-edit>
                <Button size="sm" onclick={() => (editing = e.id)}>{t('m.timetrack.edit', 'Edit')}</Button>
                <ConfirmButton
                  size="sm"
                  label={t('m.timetrack.delete', 'Delete')}
                  confirmLabel={t('m.timetrack.deleteEntry', 'Delete entry?')}
                  disabled={busy}
                  onconfirm={() => void act(() => api.delete(`/entries/${e.id}`))}
                />
              </span>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
    <p><a href="/api/m/timetrack/export" download="timetrack.csv">{t('m.timetrack.export', 'Download CSV')}</a></p>
  {/if}
</section>

<style>
  .tt-detail {
    container-type: inline-size;
    display: grid;
    gap: 0.6rem;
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
  .now,
  .project,
  .inline,
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .clock {
    font-family: var(--db-font-display, inherit);
    font-size: 1.4rem;
    font-variant-numeric: tabular-nums;
  }
  .dot {
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    flex: none;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
  }
  .name {
    font-weight: 600;
  }
  .archived .name {
    text-decoration: line-through;
    color: var(--db-muted);
  }
  .muted {
    color: var(--db-muted);
  }
  .legend {
    font-size: 0.8rem;
  }
  .actions {
    margin-inline-start: auto;
  }
  a {
    color: var(--db-accent);
  }
  a:focus-visible {
    outline: 2px solid var(--db-focus);
    outline-offset: 2px;
  }
  input,
  select {
    font: inherit;
    min-height: 2.25rem;
    color: var(--db-fg);
    background: var(--db-surface);
    border: 1px solid var(--db-border-color);
    border-radius: var(--db-radius);
    padding: 0 0.4rem;
  }
  @media (pointer: coarse) {
    input,
    select {
      min-height: 44px;
    }
    a {
      display: inline-block;
      min-height: 44px;
      line-height: 44px;
    }
  }
</style>
