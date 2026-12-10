<script lang="ts">
  // An illuminated agenda: the date as a large initial, the day's events as lines beside it.
  import type { TileProps } from '@dash/contract';
  import { formatDate, useNow, wallClock } from '@dash/ui/theme-tiles';

  interface Event { uid: string; calendarId: string; displayTitle: string; start: string; startUtc: string; allDay: boolean; timeZone: string; color: string; tags: string[]; mentions: string[] }
  let { data, level, isOwner, size, stale, t, locale, timeZone, openDetail }: TileProps<{ today: Event[]; next: Event[] }> = $props();

  const pad = (n: number): string => String(n).padStart(2, '0');
  const localDate = (at: Date): string => {
    const c = wallClock(at, timeZone);
    return `${c.year}-${pad(c.month)}-${pad(c.day)}`;
  };
  /** All-day and floating events keep their own date everywhere; others fall on the viewer's date. */
  const dateOf = (e: Event): string => (e.allDay || e.timeZone === 'floating' ? e.start.slice(0, 10) : localDate(new Date(e.startUtc)));
  const timeOf = (e: Event): string =>
    e.timeZone === 'floating' ? formatDate(`${e.start.slice(0, 19)}Z`, locale, 'UTC', { timeStyle: 'short' }) : formatDate(e.startUtc, locale, timeZone, { timeStyle: 'short' });

  const ticker = useNow(() => false);
  const today = $derived(localDate(ticker.now));
  const tomorrow = $derived(new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
  const events = $derived([...(data?.today ?? []), ...(data?.next ?? [])].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startUtc.localeCompare(b.startUtc) || a.uid.localeCompare(b.uid)));
  const compact = $derived(size.w <= 2 || size.h <= 2);
  const shown = $derived(compact ? events.filter((e) => e === (events.find((x) => !x.allDay) ?? events[0])) : events);
  const days = $derived(
    [...new Set(shown.map(dateOf))].sort().map((date) => ({ date, noon: `${date}T12:00:00Z`, events: shown.filter((e) => dateOf(e) === date) })),
  );
</script>

<div class="chronicle" class:stale>
  {#if !data}
    <p class="muted">{t('m.calendar.loading', 'Loading…')}</p>
  {:else if days.length === 0}
    <p class="muted">{t('m.calendar.empty', 'No upcoming events.')}</p>
  {:else}
    {#each days as day (day.date)}
      <section aria-label={formatDate(day.noon, locale, 'UTC', { dateStyle: 'full' })}>
        <div class="date">
          <span class="initial" data-value data-day>{Number(day.date.slice(8))}</span>
          <span class="when">
            {#if day.date === today}{t('m.calendar.today', 'Today')}{:else if day.date === tomorrow}{t('m.calendar.tomorrow', 'Tomorrow')}{:else}<span data-value>{formatDate(day.noon, locale, 'UTC', { weekday: 'short' })} {formatDate(day.noon, locale, 'UTC', { month: 'short' })}</span>{/if}
          </span>
        </div>
        <ul>
          {#each day.events as e (`${e.calendarId}|${e.uid}|${e.startUtc}`)}
            <li style:border-color={e.color}>
              <span class="time">{#if e.allDay}{t('m.calendar.allDay', 'All day')}{:else}<span data-value>{timeOf(e)}</span>{/if}</span>
              <span class="title" data-user>{e.displayTitle}</span>
              {#if e.mentions.length + e.tags.length > 0}
                <span class="marks" data-user>{[...e.mentions.map((m) => `@${m}`), ...e.tags.map((x) => `#${x}`)].join(' ')}</span>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  {/if}
  {#if level === 'edit' && isOwner && !compact}
    <button type="button" class="add" data-edit onclick={() => openDetail({ mode: 'create' })} aria-label={t('m.calendar.newEvent', 'New event')}>+</button>
  {/if}
</div>

<style>
  .chronicle { display: flex; flex-direction: column; gap: 0.5rem; width: 100%; height: 100%; overflow: auto; }
  .stale { opacity: 0.8; }
  .muted { margin: 0; color: var(--db-muted); }
  section { display: flex; gap: 0.75rem; }
  .date { flex: none; width: 3.5rem; text-align: center; line-height: 1; }
  .initial { display: grid; place-items: center; height: 2.7rem; font-family: var(--db-font-display); font-size: 2.1rem; color: var(--db-surface); background: var(--db-accent); border: 3px double var(--db-surface); outline: 1px solid var(--db-border-color); }
  .when { display: block; margin-top: 0.3rem; font-family: var(--db-font-heading); font-size: 0.8rem; color: var(--db-muted); }
  ul { flex: 1; min-width: 0; margin: 0; padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 0.5rem; margin-bottom: 0.2rem; padding-left: 0.5rem; border-left: 3px solid; line-height: 1.35; }
  .time { min-width: 4.2em; font-size: 0.9rem; color: var(--db-muted); }
  .title { flex: 1; min-width: 6em; overflow-wrap: anywhere; }
  .marks { font-size: 0.8rem; color: var(--db-muted); }
  .add { position: sticky; bottom: 0; align-self: flex-end; min-width: 2.4rem; min-height: 2.4rem; font: inherit; font-size: 1.2rem; color: var(--db-fg); background: var(--db-surface); border: var(--db-border); border-radius: 50%; cursor: pointer; }
</style>
