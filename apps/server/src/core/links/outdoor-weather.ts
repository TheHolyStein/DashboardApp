// Today's events tagged `outdoor` + the weather -> one warning per event when rain or heavy pollen is expected.
import { z } from 'zod';
import type { EventPayload } from '@dash/contract';
import type { Link, LinkContext } from './registry.js';

const options = z.object({ pollenLevel: z.number().min(0).max(5).default(4) });
type Weather = EventPayload<'weather.updated'>;
type Day = EventPayload<'calendar.day.summary'>;

/** Remembered keys of events that were already announced (oldest dropped first). */
const MAX_NOTIFIED = 200;

const DAY_MS = 86_400_000;

/** A summary from before yesterday (UTC, which covers every time zone) is stale; its `date` is the user's own day. */
const isStale = (day: Day, nowMs: number): boolean => day.date < new Date(nowMs - DAY_MS).toISOString().slice(0, 10);

/** An announced event: its key and when it ends. An entry goes only once its event is over by a margin. */
interface Seen { key: string; end: number }
const MARGIN_MS = DAY_MS;

/** Reads the stored entries; an older state held plain keys ending with the event's start (end unknown: start + a day). */
function loadSeen(ctx: LinkContext, nowMs: number): { all: Seen[]; kept: Seen[] } {
  const raw = ctx.state.get<Array<Seen | string>>('notified') ?? [];
  const all = raw.map((e): Seen => (typeof e === 'string' ? { key: e, end: Date.parse(e.slice(e.lastIndexOf('|') + 1)) + DAY_MS } : e));
  return { all, kept: all.filter((e) => !(e.end + MARGIN_MS < nowMs)) };
}

function evaluate(ctx: LinkContext, userId: string, day: Day, weather: Weather): void {
  const { pollenLevel } = ctx.options as z.infer<typeof options>;
  const nowMs = ctx.now().getTime();
  if (isStale(day, nowMs)) return;
  const { all, kept: notified } = loadSeen(ctx, nowMs);
  const fresh: Seen[] = [];
  for (const ev of day.events) {
    if (!ev.tags.includes('outdoor')) continue;
    const endMs = Date.parse(ev.end);
    if (!(endMs > nowMs)) continue; // already over
    // By event, not by day: an event over midnight is in two summaries.
    const key = `${userId}|${ev.uid}|${ev.start}`;
    if (notified.some((e) => e.key === key) || fresh.some((e) => e.key === key)) continue;
    const rain = weather.nextPrecip !== null && Date.parse(weather.nextPrecip.at) < endMs;
    const pollen = weather.pollenMax !== null && weather.pollenMax >= pollenLevel;
    if (!rain && !pollen) continue;
    fresh.push({ key, end: endMs });
    ctx.notify({
      level: 'info',
      title: `${ev.title}: ${rain ? 'rain is expected' : 'high pollen'}`,
      titleKey: rain ? 'links.outdoor.rain' : 'links.outdoor.pollen',
      vars: { title: ev.title },
      userIds: [userId],
      dedupeKey: `links.outdoor.${key}`,
    });
  }
  if (fresh.length > 0 || notified.length !== all.length) {
    ctx.state.set('notified', [...notified, ...fresh].slice(-MAX_NOTIFIED));
  }
}

export const outdoorWeatherLink: Link = {
  id: 'outdoor-weather',
  name: 'Outdoor plans and weather',
  description: 'Warns a user once about an event tagged "outdoor" when rain is expected before it ends or the pollen count is high.',
  needs: ['calendar', 'weather'],
  defaultOn: true,
  options,
  on: {
    'calendar.day.summary': (day, ctx) => {
      const days = { ...(ctx.state.get<Record<string, Day>>('days') ?? {}), [day.userId]: day };
      ctx.state.set('days', days);
      const weather = ctx.state.get<Weather>('weather');
      if (weather) evaluate(ctx, day.userId, day, weather);
    },
    'weather.updated': (weather, ctx) => {
      ctx.state.set('weather', weather);
      const nowMs = ctx.now().getTime();
      const days = Object.fromEntries(Object.entries(ctx.state.get<Record<string, Day>>('days') ?? {}).filter(([, d]) => !isStale(d, nowMs)));
      ctx.state.set('days', days);
      const { all, kept } = loadSeen(ctx, nowMs);
      if (kept.length !== all.length) ctx.state.set('notified', kept);
      for (const [userId, day] of Object.entries(days)) evaluate(ctx, userId, day, weather);
    },
  },
};
