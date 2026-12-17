<script lang="ts">
  // Journal detail: write or edit a day, browse earlier entries, 30-day chart. Everything private is fetched through
  // caller-scoped routes; a viewer of a shared page (not the owner) sees nothing but the public prompt.
  import { onMount } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, Chart, ConfirmButton, Empty, InlineError, formatDateTime, serial } from '@dash/ui';
  import {
    GRATITUDE_MAX_CHARS,
    GRATITUDE_MAX_LINES,
    TEXT_MAX,
    type Entry,
    type EntryAnswer,
    type EntryList,
    type ListItem,
    type Overview,
    type Snapshot,
  } from '../manifest.js';
  import { parseRating, ratingPoints } from './model.js';
  import { prompts } from './prompts.js';

  let { data, level, isOwner, api, t, locale, close }: DetailProps<Snapshot> = $props();

  const canEdit = $derived(level === 'edit' && isOwner);
  const dayLabel = (date: string): string => formatDateTime(`${date}T12:00:00Z`, { timeZone: 'UTC', locale, style: 'weekdayDate' });

  let overview = $state.raw<Overview | undefined>();
  let items = $state.raw<ListItem[]>([]);
  let next = $state<string | null>(null);
  let loadFailed = $state(false);
  let saveFailed = $state(false);
  let busy = $state(false);

  let date = $state('');
  let existing = $state.raw<Entry | null>(null);
  let mood = $state<number | null>(null);
  let energy = $state<number | null>(null);
  let gratitude = $state<string[]>(['', '', '']);
  let text = $state('');

  const today = $derived(overview?.date ?? data?.date ?? '');
  let promptFor = $state<number | undefined>();
  const promptIndex = $derived(promptFor ?? data?.promptIndex ?? 0);
  const promptText = $derived(prompts(t)[promptIndex] ?? '');

  function fill(entry: Entry | null): void {
    existing = entry;
    mood = parseRating(entry?.mood);
    energy = parseRating(entry?.energy);
    gratitude = Array.from({ length: GRATITUDE_MAX_LINES }, (_, i) => entry?.gratitude[i] ?? '');
    text = entry?.text ?? '';
  }

  async function loadOverview(): Promise<void> {
    try {
      overview = await api.get<Overview>('/overview');
      loadFailed = false;
      if (date === '') {
        date = overview.date;
        promptFor = overview.promptIndex;
        fill(overview.today);
      }
    } catch {
      loadFailed = true;
    }
  }

  async function loadList(more = false): Promise<void> {
    try {
      const list = await api.get<EntryList>('/entries', more && next ? { before: next } : undefined);
      items = more ? [...items, ...list.items] : list.items;
      next = list.next;
    } catch {
      loadFailed = true;
    }
  }

  const select = serial(async (day: string): Promise<void> => {
    if (day === '' || day === date) return;
    try {
      const answer = await api.get<EntryAnswer>(`/entries/${day}`);
      date = answer.date;
      promptFor = answer.promptIndex;
      fill(answer.entry);
      saveFailed = false;
    } catch {
      loadFailed = true;
    }
  });

  const refresh = async (): Promise<void> => {
    await Promise.all([loadOverview(), loadList()]);
  };

  const save = serial(async (): Promise<void> => {
    busy = true;
    saveFailed = false;
    try {
      const answer = await api.put<EntryAnswer>(`/entries/${date}`, { mood, energy, gratitude, text });
      fill(answer.entry);
      await refresh();
    } catch {
      saveFailed = true;
    } finally {
      busy = false;
    }
  });

  const remove = serial(async (): Promise<void> => {
    busy = true;
    saveFailed = false;
    try {
      await api.delete(`/entries/${date}`);
      fill(null);
      await refresh();
    } catch {
      saveFailed = true;
    } finally {
      busy = false;
    }
  });

  onMount(() => {
    if (isOwner) void refresh();
  });

  const chart = $derived(overview?.chart ?? []);
  const moodLabel = $derived(t('m.journal.mood', 'Mood'));
  const energyLabel = $derived(t('m.journal.energy', 'Energy'));
  const hasChart = $derived(chart.some((d) => d.mood !== null || d.energy !== null));
</script>

<section class="journal-detail">
  <h2>{t('m.journal.detail', 'Journal')}</h2>
  {#if !isOwner}
    {#if data}<p class="prompt">{prompts(t)[data.promptIndex] ?? ''}</p>{/if}
    <p class="muted">{t('m.journal.private', 'This journal is private.')}</p>
  {:else}
    {#if loadFailed}<InlineError message={t('m.journal.loadFailed', 'Could not load your journal.')} onretry={refresh} />{/if}
    {#if overview}
      <p class="muted stats">
        <span><span data-value>{overview.streak}</span> {t('m.journal.streakDays', 'day streak')}</span>
        <span>{t('m.journal.best', 'best')} <span data-value>{overview.best}</span></span>
      </p>
    {/if}

    <div class="day">
      <label>
        {t('m.journal.day', 'Day')}
        <input type="date" value={date} max={today} onchange={(e) => void select(e.currentTarget.value)} />
      </label>
      {#if date !== '' && today !== '' && date !== today}
        <Button size="sm" onclick={() => void select(today)}>{t('m.journal.goToday', 'Today')}</Button>
      {/if}
      {#if date}<span class="muted" data-value>{dayLabel(date)}</span>{/if}
    </div>
    <p class="prompt">{promptText}</p>

    {#if canEdit}
      <div class="ratings" data-edit>
        <fieldset>
          <legend>{moodLabel}</legend>
          {#each [1, 2, 3, 4, 5] as n (n)}
            <button type="button" class="rate" aria-pressed={mood === n} onclick={() => (mood = mood === n ? null : n)}>
              <span data-value>{n}</span>
            </button>
          {/each}
        </fieldset>
        <fieldset>
          <legend>{energyLabel}</legend>
          {#each [1, 2, 3, 4, 5] as n (n)}
            <button type="button" class="rate" aria-pressed={energy === n} onclick={() => (energy = energy === n ? null : n)}>
              <span data-value>{n}</span>
            </button>
          {/each}
        </fieldset>
      </div>
      <div class="grat" data-edit>
        <p>{t('m.journal.gratitude', 'Grateful for')}</p>
        {#each [0, 1, 2] as i (i)}
          <input
            type="text"
            maxlength={GRATITUDE_MAX_CHARS}
            aria-label={t('m.journal.gratitudeLine', 'Gratitude line {n}', { n: i + 1 })}
            bind:value={gratitude[i]}
          />
        {/each}
      </div>
      <label class="body">
        {t('m.journal.text', 'Your entry')}
        <textarea rows="8" maxlength={TEXT_MAX} bind:value={text} data-edit></textarea>
      </label>
      <div class="actions">
        <Button variant="primary" busy={busy || date === ""} data-edit onclick={() => void save()}>{t('m.journal.save', 'Save')}</Button>
        {#if existing}
          <span data-edit>
            <ConfirmButton
              label={t('m.journal.delete', 'Delete entry')}
              confirmLabel={t('m.journal.deleteConfirm', 'Delete this entry?')}
              disabled={busy}
              onconfirm={() => remove()}
            />
          </span>
        {/if}
      </div>
      {#if saveFailed}<InlineError message={t('m.journal.saveFailed', 'Could not save.')} onretry={() => save()} />{/if}
    {:else if existing}
      <p class="stats">
        <span>{moodLabel} <span data-value>{existing.mood ?? '-'}</span></span>
        <span>{energyLabel} <span data-value>{existing.energy ?? '-'}</span></span>
      </p>
      {#each existing.gratitude as g, i (i)}<p data-user>{g}</p>{/each}
      <p class="entry-text" data-user>{existing.text}</p>
    {/if}

    <h3>{t('m.journal.chartTitle', 'Mood and energy, last 30 days')}</h3>
    {#if hasChart}
      <Chart
        kind="line"
        series={[
          { label: moodLabel, points: ratingPoints(chart, 'mood') },
          { label: energyLabel, points: ratingPoints(chart, 'energy') },
        ]}
        height={140}
        {locale}
        timeZone="UTC"
        ariaLabel={t('m.journal.chart', 'Mood and energy per day, last 30 days')}
      />
    {:else}
      <Empty text={t('m.journal.noChart', 'No ratings in the last 30 days.')} />
    {/if}

    <h3>{t('m.journal.history', 'Earlier entries')}</h3>
    {#if items.length === 0}
      <Empty text={t('m.journal.noEntries', 'No entries yet.')} />
    {:else}
      <ul class="history">
        {#each items as item (item.date)}
          <li>
            <button type="button" class="entry" aria-current={item.date === date} onclick={() => void select(item.date)}>
              <span data-value>{dayLabel(item.date)}</span>
              <span class="muted" data-value>{item.mood ?? '-'}/{item.energy ?? '-'}</span>
              <span class="preview" data-user>{item.preview}</span>
            </button>
          </li>
        {/each}
      </ul>
      {#if next}<Button size="sm" onclick={() => void loadList(true)}>{t('m.journal.more', 'Load more')}</Button>{/if}
    {/if}
  {/if}
  <Button onclick={() => close()}>{t('m.journal.close', 'Close')}</Button>
</section>

<style>
  .journal-detail { display: grid; gap: 0.6rem; color: var(--db-fg); font-family: var(--db-font-body); }
  h2, h3, p { margin: 0; }
  h3 { font-family: var(--db-font-heading); font-size: 1rem; }
  .muted { color: var(--db-muted); font-size: 0.9em; }
  .prompt { font-style: italic; }
  .stats { display: flex; gap: 1rem; flex-wrap: wrap; }
  .day { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
  .ratings { display: flex; gap: 1rem; flex-wrap: wrap; }
  fieldset { border: 0; margin: 0; padding: 0; display: flex; gap: 0.3rem; align-items: center; }
  legend { float: left; margin-right: 0.5rem; padding: 0; }
  .rate { min-width: 2.2rem; min-height: 2.2rem; border: 2px solid var(--db-accent); background: transparent; color: var(--db-fg); border-radius: 50%; cursor: pointer; }
  .rate[aria-pressed='true'] { background: var(--db-accent); color: var(--db-bg); }
  .grat { display: grid; gap: 0.3rem; }
  input, textarea { font: inherit; color: var(--db-fg); background: transparent; border: 1px solid var(--db-muted); border-radius: 4px; padding: 0.3rem; }
  .body { display: grid; gap: 0.2rem; }
  textarea { resize: vertical; width: 100%; box-sizing: border-box; }
  .actions { display: flex; gap: 0.6rem; align-items: center; }
  .entry-text { white-space: pre-wrap; }
  .history { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.2rem; }
  .entry { display: flex; gap: 0.6rem; width: 100%; text-align: left; background: transparent; color: var(--db-fg); border: 0; border-bottom: 1px solid var(--db-muted); padding: 0.4rem 0.2rem; cursor: pointer; font: inherit; min-height: 2.2rem; }
  .entry[aria-current='true'] { outline: 2px solid var(--db-accent); }
  .preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
  :is(button, input, textarea):focus-visible { outline: 2px solid var(--db-accent); outline-offset: 2px; }
  @media (pointer: coarse) { .rate, .entry, input { min-height: 44px; min-width: 44px; } }
</style>
