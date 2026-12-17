<script lang="ts">
  // Water detail: today's ring, add/undo, a 7-day chart with the goal line, history, and (owner, edit) the settings of
  // goal, quick-add sizes and reminders. A viewer of someone else's page sees the owner's tile snapshot read-only.
  import type { DetailProps } from '@dash/contract';
  import { untrack } from 'svelte';
  import { Button, Empty, InlineError, serial } from '@dash/ui';
  import type { Overview, Prefs, Settings, Snapshot } from '../manifest.js';
  import { formatMl, fraction, isCurrent, newer, parseSizes, weekdayLabel } from './model.js';
  import Ring from './Ring.svelte';

  let { data: pushed, level, isOwner, api, t, locale, close }: DetailProps<Snapshot, Settings> = $props();

  let overview = $state.raw<Overview | undefined>(undefined);
  let loadFailed = $state(false);
  let failed = $state(false);
  let custom = $state('');
  let goal = $state('2000');
  let sizesText = $state('150, 250, 500');
  let remind = $state(false);
  let wake = $state('8');
  let sleep = $state('22');
  let every = $state('90');

  const canEdit = $derived(level === 'edit' && isOwner);
  const view = $derived<Overview | undefined>(isOwner ? overview : undefined);

  function fillForm(p: Prefs): void {
    goal = String(p.goalMl);
    sizesText = p.sizes.join(', ');
    remind = p.reminders.enabled;
    wake = String(p.reminders.wakeHour);
    sleep = String(p.reminders.sleepHour);
    every = String(p.reminders.everyMin);
  }

  let seq = 0;
  async function load(): Promise<void> {
    if (!isOwner) return;
    const mine = ++seq;
    try {
      const res = await api.get<Overview>('/overview');
      if (mine !== seq) return;
      const first = !overview;
      overview = newer(overview, res);
      if (first) fillForm(res.prefs);
      loadFailed = false;
    } catch {
      if (mine === seq) loadFailed = true;
    }
  }

  // Read on open and whenever the pushed stamp is newer than what we hold (another device, midnight).
  $effect(() => {
    const next = pushed;
    untrack(() => {
      if (isOwner && (!next || !isCurrent(overview, next))) void load();
    });
  });

  /** serial(): writes run one after another; each answer is the overview after all earlier writes. */
  const send = serial(async (run: () => Promise<Overview>, refill = false): Promise<void> => {
    failed = false;
    try {
      seq++;
      overview = newer(overview, await run());
      if (refill && overview) fillForm(overview.prefs);
    } catch {
      failed = true;
    }
  });

  const addMl = (ml: number): Promise<void> => send(() => api.post<Overview>('/entries', { ml }));
  const undo = (): Promise<void> => send(() => api.delete<Overview>('/entries/last'));

  function addCustom(): void {
    const ml = Number(custom);
    if (!Number.isInteger(ml) || ml < 1 || ml > 3000) {
      failed = true;
      return;
    }
    void addMl(ml).then(() => {
      if (!failed) custom = '';
    });
  }

  function savePrefs(): void {
    const sizes = parseSizes(sizesText);
    const body = {
      goalMl: Number(goal),
      sizes,
      reminders: { enabled: remind, wakeHour: Number(wake), sleepHour: Number(sleep), everyMin: Number(every) },
    };
    if (!sizes || !Number.isInteger(body.goalMl) || body.goalMl < 250 || body.goalMl > 10_000) {
      failed = true;
      return;
    }
    void send(() => api.put<Overview>('/prefs', body), true);
  }

  const chartMax = $derived(view ? Math.max(view.goalMl, ...view.days.map((d) => d.ml), 1) : 1);
  const timeOf = (iso: string): string => new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(new Date(iso));
</script>

<section class="water-detail">
  <h2>{t('m.water.detail', 'Water')}</h2>
  {#if loadFailed}<InlineError message={t('m.water.loadFailed', 'Could not load your water data.')} />{/if}
  {#if view}
    <div class="top">
      <Ring
        fraction={fraction(view.totalMl, view.goalMl)}
        label={t('m.water.ringLabel', 'Water today: {drunk} of {goal}', {
          drunk: formatMl(view.totalMl, locale),
          goal: formatMl(view.goalMl, locale),
        })}
        text={formatMl(view.totalMl, locale)}
      />
      <p>
        <span data-value>{formatMl(view.goalMl, locale)}</span>
        {t('m.water.goal', 'daily goal')} · <span data-value>{view.streak}</span>
        {t('m.water.streakDays', 'day streak')}
      </p>
    </div>

    {#if canEdit}
      <div class="row" data-edit>
        {#each view.sizes as ml (ml)}
          <Button size="sm" data-edit onclick={() => void addMl(ml)}><span data-value>+{ml}</span></Button>
        {/each}
        <label>
          {t('m.water.custom', 'Custom amount (ml)')}
          <input type="number" min="1" max="3000" bind:value={custom} data-edit />
        </label>
        <Button size="sm" data-edit onclick={addCustom}>{t('m.water.add', 'Add')}</Button>
        <Button size="sm" variant="ghost" data-edit disabled={!view.canUndo} onclick={() => void undo()}>
          {t('m.water.undo', 'Undo')}
        </Button>
      </div>
    {/if}
    {#if failed}<InlineError message={t('m.water.saveFailed', 'Could not save your change.')} />{/if}

    <h3>{t('m.water.week', 'Last 7 days')}</h3>
    <svg class="chart" viewBox="0 0 140 70" role="img" aria-label={t('m.water.chartLabel', 'Water per day, last 7 days')}>
      {#each view.days as d, i (d.date)}
        <rect
          class="bar"
          class:met={d.ml >= view.goalMl}
          x={i * 20 + 3}
          y={60 - (d.ml / chartMax) * 56}
          width="14"
          height={(d.ml / chartMax) * 56}
        ><title data-value>{d.date}: {formatMl(d.ml, locale)}</title></rect>
        <text x={i * 20 + 10} y="68" text-anchor="middle" class="day" data-value>{weekdayLabel(d.date, locale)}</text>
      {/each}
      <line class="goal" x1="0" x2="140" y1={60 - (view.goalMl / chartMax) * 56} y2={60 - (view.goalMl / chartMax) * 56} />
    </svg>
  {:else if !isOwner}
    <Empty text={t('m.water.private', 'Hydration is private to its owner.')} />
  {:else}
    <p>{t('m.water.loading', 'Loading')}</p>
  {/if}

  {#if overview && isOwner}
    <h3>{t('m.water.today', 'Today')}</h3>
    {#if overview.entries.length === 0}
      <Empty text={t('m.water.noEntries', 'Nothing logged yet today.')} />
    {:else}
      <ul>
        {#each overview.entries as e (e.id)}
          <li><span data-value>{timeOf(e.at)}</span> <span data-value>{formatMl(e.ml, locale)}</span></li>
        {/each}
      </ul>
    {/if}
    <h3>{t('m.water.history', 'History')}</h3>
    <ul class="hist">
      {#each [...overview.history].reverse().slice(0, 14) as d (d.date)}
        <li><span data-value>{d.date}</span> <span data-value>{formatMl(d.ml, locale)}</span></li>
      {/each}
    </ul>
  {/if}

  {#if canEdit && overview}
    <form
      data-edit
      onsubmit={(e) => {
        e.preventDefault();
        savePrefs();
      }}
    >
      <h3>{t('m.water.settings', 'Settings')}</h3>
      <label>{t('m.water.goalMl', 'Daily goal (ml)')}<input type="number" min="250" max="10000" bind:value={goal} data-edit /></label>
      <label>{t('m.water.sizes', 'Quick-add sizes in ml (up to 5, comma separated)')}<input bind:value={sizesText} data-edit /></label>
      <label class="check"><input type="checkbox" bind:checked={remind} data-edit />{t('m.water.remind', 'Remind me when I am behind')}</label>
      <label>{t('m.water.wake', 'Wake hour')}<input type="number" min="0" max="23" bind:value={wake} data-edit /></label>
      <label>{t('m.water.sleep', 'Sleep hour')}<input type="number" min="1" max="24" bind:value={sleep} data-edit /></label>
      <label>{t('m.water.every', 'At most every (minutes)')}<input type="number" min="15" max="720" bind:value={every} data-edit /></label>
      <Button type="submit" variant="primary" data-edit>{t('m.water.save', 'Save')}</Button>
    </form>
  {/if}
  <Button onclick={() => close()}>{t('m.water.close', 'Close')}</Button>
</section>

<style>
  .water-detail { color: var(--db-fg); font-family: var(--db-font-body); display: flex; flex-direction: column; gap: 0.5rem; }
  h2, h3 { margin: 0; font-family: var(--db-font-heading); }
  h3 { font-size: 1rem; }
  .top { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; }
  .row { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: end; }
  label { display: flex; flex-direction: column; gap: 0.15rem; font-size: 0.9em; }
  label.check { flex-direction: row; align-items: center; gap: 0.4rem; }
  input:not([type='checkbox']) { font: inherit; padding: 0.35rem; min-height: 2.25rem; width: 8rem; max-width: 100%; color: var(--db-fg); background: var(--db-surface, transparent); border: var(--db-border, 1px solid currentColor); border-radius: var(--db-radius, 6px); }
  form { display: flex; flex-direction: column; gap: 0.4rem; align-items: flex-start; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; gap: 0.6rem; }
  .chart { width: 100%; max-width: 28rem; }
  .bar { fill: var(--db-muted, #9aa3b2); }
  .bar.met { fill: var(--db-accent, #1d4ed8); }
  .goal { stroke: var(--db-fg); stroke-width: 0.6; stroke-dasharray: 3 2; }
  .day { fill: var(--db-fg); font-size: 6px; }
  @media (pointer: coarse) { input:not([type='checkbox']) { min-height: 2.75rem; } }
</style>
