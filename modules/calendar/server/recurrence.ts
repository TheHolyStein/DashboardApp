import ICAL from 'ical.js';
import { readResource, wallString, type Resource, type ResourceEvent } from './ical.js';
import { ianaOffset, isIanaZone, utcToWall, wallMsOf, wallToUtc } from './zones.js';
import type { StoredEvent } from './events-repo.js';

export interface Occurrence {
  calendarId: string;
  uid: string;
  /** '' for a single event; otherwise the original start of the instance (UTC `…Z`, or a date for all-day). */
  recurrenceId: string;
  title: string;
  description: string;
  location: string;
  allDay: boolean;
  /** Zone of `start` / `end`: IANA name, `UTC` or `floating` (all-day events are always `floating`). */
  timeZone: string;
  /** Wall clock in `timeZone` (`YYYY-MM-DDTHH:mm:ss`; all-day: `YYYY-MM-DD`, `end` exclusive). */
  start: string;
  end: string;
  /** ISO instants. All-day: midnight UTC of the date, so the date is the same for every viewer. */
  startUtc: string;
  endUtc: string;
  isOverride: boolean;
  isRecurring: boolean;
  isPrivate: boolean;
  /** The series' RRULE (also on its overridden instances), null for a single event. */
  rrule: string | null;
  /** Start / end of the series' first instance (same form as `start` / `end`); a single event's own. */
  seriesStart: string;
  seriesEnd: string;
}

const DAY_MS = 86_400_000;
export const MAX_RANGE_DAYS = 400;
export const MAX_OCCURRENCES = 2000;
/** Upper bound for ical.js iterations per series (a FREQ=SECONDLY rule must not hang the server). */
const MAX_STEPS = 60_000;

function occurrenceOf(calendarId: string, ev: ResourceEvent, series: ResourceEvent | undefined, o: { startMs: number; endMs: number; recurrenceId: string; isOverride: boolean }): Occurrence {
  const p = ev.parsed;
  const startWall = p.allDay ? o.startMs : utcToWall(ev.zone, o.startMs);
  const endWall = p.allDay ? o.endMs : utcToWall(ev.zone, o.endMs);
  return {
    calendarId,
    uid: p.uid,
    recurrenceId: o.recurrenceId,
    title: p.title,
    description: p.description,
    location: p.location,
    allDay: p.allDay,
    timeZone: p.timeZone,
    start: wallString(startWall, p.allDay),
    end: wallString(endWall, p.allDay),
    startUtc: new Date(o.startMs).toISOString(),
    endUtc: new Date(o.endMs).toISOString(),
    isOverride: o.isOverride,
    isRecurring: ev.recurring || p.recurrenceId !== '',
    isPrivate: ev.isPrivate,
    rrule: series?.parsed.rrule ?? null,
    seriesStart: (series ?? ev).parsed.start,
    seriesEnd: (series ?? ev).parsed.end,
  };
}

function keyOf(t: ICAL.Time): string {
  if (t.isDate) return wallString(wallMsOf({ year: t.year, month: t.month, day: t.day, hour: 0, minute: 0, second: 0 }), true);
  const utc = wallToUtc(t.zone, wallMsOf(t));
  return `${new Date(utc).toISOString().slice(0, 19)}Z`;
}

/**
 * For a COUNT-less HOURLY, DAILY or WEEKLY rule, DTSTART moved forward by whole intervals to shortly before `fromMs`, so an
 * old series does not burn its iteration budget (or hundreds of zone conversions) before it reaches the window. The
 * wall-clock phase is unchanged, so the instances in and after the window are the same ones (BYDAY, BYHOUR, ... filters
 * included); only those before the new start are not seen. The margin keeps the new start well before the window:
 * two days, and for WEEKLY two weeks plus one interval, because the partial first week of the shifted start is skipped.
 */
function skipAhead(master: ResourceEvent, fromMs: number): ICAL.Time {
  const t0 = master.dtstart;
  const rule: unknown = master.vevent.getFirstPropertyValue('rrule');
  if (!(rule instanceof ICAL.Recur) || rule.count != null || rule.getComponent('BYSETPOS').length > 0) return t0;
  const interval = Math.max(1, rule.interval || 1);
  let stepMs: number;
  let marginMs: number;
  if (rule.freq === 'HOURLY' && !master.parsed.allDay) {
    stepMs = interval * 3_600_000;
    marginMs = 2 * DAY_MS;
  } else if (rule.freq === 'DAILY') {
    stepMs = interval * DAY_MS;
    marginMs = 2 * DAY_MS;
  } else if (rule.freq === 'WEEKLY') {
    stepMs = interval * 7 * DAY_MS;
    marginMs = 14 * DAY_MS + stepMs;
  } else return t0;
  const steps = Math.floor((fromMs - marginMs - wallMsOf(t0)) / stepMs);
  if (steps <= 0) return t0;
  const t = t0.clone();
  // adjust() moves the wall-clock fields by whole days and hours and normalises them. addDuration() left them
  // unnormalised (day 3000 of a month and so on), and the day of the week the iterator computed from those fields
  // was wrong (it put weekly series on the wrong weekday).
  const hours = rule.freq === 'HOURLY' ? steps * interval : 0;
  const days = rule.freq === 'HOURLY' ? 0 : steps * interval * (rule.freq === 'WEEKLY' ? 7 : 1);
  t.adjust(days + Math.floor(hours / 24), hours % 24, 0, 0);
  return t;
}

const resourceCache = new Map<string, Resource | null>();
const RESOURCE_CACHE_SIZE = 512; // ~50 KB per parsed series: about 25 MB when full

/** The parsed resource of a stored row, kept by etag (parsing and building zone tables dominate a range read); null when unreadable. Never mutated by expansion. */
export function cachedResource(row: StoredEvent, toYear: number, onUnreadable?: (row: StoredEvent, err: unknown) => void): Resource | null {
  const key = row.etag === '' ? undefined : `${row.calendar_id}\u0000${row.uid}\u0000${row.etag}\u0000${toYear}`;
  if (key !== undefined && resourceCache.has(key)) {
    const hit = resourceCache.get(key) ?? null;
    resourceCache.delete(key); // refresh recency
    resourceCache.set(key, hit);
    return hit;
  }
  let resource: Resource | null;
  try {
    resource = readResource(row.ics, { toYear });
  } catch (err) {
    resource = null;
    onUnreadable?.(row, err); // once per parse: later hits come from the cache
  }
  if (key !== undefined) {
    resourceCache.set(key, resource);
    if (resourceCache.size > RESOURCE_CACHE_SIZE) resourceCache.delete(resourceCache.keys().next().value as string);
  }
  return resource;
}

/** Start instants (UTC ms) of the instances a master generates, in order, until `stopMs`; `info.truncated` is set when the iteration cap ended it early. */
function* instances(master: ResourceEvent, stopMs: number, fromMs = Number.NEGATIVE_INFINITY, info?: { truncated: boolean; noSkip?: boolean }): Generator<{ startMs: number; key: string }> {
  const t0 = master.dtstart;
  const allDay = master.parsed.allDay;
  const startOf = (t: ICAL.Time): number =>
    allDay ? wallMsOf({ year: t.year, month: t.month, day: t.day, hour: 0, minute: 0, second: 0 }) : wallToUtc(t.zone, wallMsOf(t));
  if (!master.recurring) {
    yield { startMs: master.startMs, key: '' };
    return;
  }
  // Parsing refuses the rules ical.js cannot expand; should one still throw, the series ends here instead of taking
  // the whole range read (all calendars of the viewer) down with it.
  let it: ICAL.RecurExpansion;
  try {
    it = new ICAL.RecurExpansion({ component: master.vevent, dtstart: Number.isFinite(fromMs) && !info?.noSkip ? skipAhead(master, fromMs) : t0 });
  } catch {
    if (info) info.truncated = true;
    return;
  }
  for (let steps = 0; steps < MAX_STEPS; steps++) {
    let t: ICAL.Time | null;
    try {
      t = it.next();
    } catch {
      if (info) info.truncated = true;
      return;
    }
    if (!t) return;
    const startMs = startOf(t);
    // Wall-clock order and UTC order differ by at most the DST shift; one day of slack is plenty.
    if (startMs > stopMs + DAY_MS) return;
    yield { startMs, key: keyOf(t) };
  }
  if (info) info.truncated = true;
}

/**
 * Occurrences overlapping `[from, to)` of the events' resources, sorted by start. Events of one resource (master and
 * overrides) may be passed as several rows; they are read from the stored ICS once. The window is capped at 400 days
 * and the result at `max` entries (default 2000); `info.truncated` is set when the window, `max` or the per-series
 * iteration cap cut the result short. Cancelled events and cancelled overrides are left out.
 */
export interface ExpandInfo {
  /** Out: set when the window, `max` or the per-series iteration cap cut the result short. */
  truncated: boolean;
  /** In: the viewer's IANA zone. All-day and floating occurrences are matched against the window by wall clock in it (default UTC). */
  timeZone?: string;
  /** In (tests): iterate every series from its own start, never skipping ahead. */
  noSkip?: boolean;
  /** In: called when a stored resource cannot be read (e.g. it breaks a limit added after it was stored); once per stored version. */
  onUnreadable?: (row: StoredEvent, err: unknown) => void;
}

export function expand(events: StoredEvent[], from: Date, to: Date, max: number = MAX_OCCURRENCES, info?: ExpandInfo): Occurrence[] {
  const fromMs = from.getTime();
  const toMs = Math.min(to.getTime(), fromMs + MAX_RANGE_DAYS * DAY_MS);
  if (info && to.getTime() > toMs) info.truncated = true;
  if (!(toMs > fromMs) || max <= 0) return [];
  const toYear = new Date(toMs).getUTCFullYear() + 1;

  const resources = new Map<string, StoredEvent>();
  for (const row of events) {
    const key = `${row.calendar_id}\u0000${row.uid}`;
    if (!resources.has(key)) resources.set(key, row);
  }

  const viewer = info?.timeZone !== undefined && isIanaZone(info.timeZone) ? info.timeZone : 'UTC';
  const fromWall = fromMs + ianaOffset(viewer, fromMs) * 1000;
  const toWall = toMs + ianaOffset(viewer, toMs) * 1000;
  // All-day and floating events have no instant: their wall clock is compared with the window's wall clock in the viewer's zone.
  const inWindow = (startMs: number, endMs: number, floating: boolean): boolean =>
    floating
      ? startMs < toWall && Math.max(endMs, startMs + 1) > fromWall
      : startMs < toMs && Math.max(endMs, startMs + 1) > fromMs;
  const out: Occurrence[] = [];

  for (const row of resources.values()) {
    const resource = cachedResource(row, toYear, info?.onUnreadable);
    if (!resource) continue; // an unreadable stored resource must not take the whole range down
    const master = resource.events.find((e) => e.parsed.recurrenceId === '');
    const overrides = resource.events.filter((e) => e.parsed.recurrenceId !== '');
    const overridden = new Set(overrides.map((e) => e.parsed.recurrenceId));
    const found: Occurrence[] = [];

    if (master && !master.cancelled) {
      const duration = master.endMs - master.startMs;
      // an instance that started up to one duration before the window still overlaps it: skip ahead no further
      for (const inst of instances(master, toMs, fromMs - duration, info)) {
        if (inst.key !== '' && overridden.has(inst.key)) continue;
        const endMs = inst.startMs + duration;
        if (inWindow(inst.startMs, endMs, master.parsed.timeZone === 'floating')) {
          found.push(occurrenceOf(row.calendar_id, master, master, { startMs: inst.startMs, endMs, recurrenceId: inst.key, isOverride: false }));
          if (found.length >= max) {
            if (info) info.truncated = true;
            break;
          }
        }
      }
    }
    for (const ov of overrides) {
      if (ov.cancelled || (master?.cancelled ?? false)) continue;
      if (inWindow(ov.startMs, ov.endMs, ov.parsed.timeZone === 'floating')) {
        found.push(occurrenceOf(row.calendar_id, ov, master, { startMs: ov.startMs, endMs: ov.endMs, recurrenceId: ov.parsed.recurrenceId, isOverride: true }));
      }
    }
    out.push(...found);
  }

  out.sort((a, b) => (a.startUtc < b.startUtc ? -1 : a.startUtc > b.startUtc ? 1 : a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  return out.slice(0, max);
}

/**
 * UTC ms at which the last instance of a master ends, or null when the series has no end (no COUNT/UNTIL, or one so
 * large that it is treated as endless). A single event ends at its own end.
 */
export function seriesEnd(master: ResourceEvent): number | null {
  if (!master.recurring) return master.endMs;
  const rule: unknown = master.vevent.getFirstPropertyValue('rrule');
  const bounded = rule instanceof ICAL.Recur && (rule.count != null || rule.until != null);
  const rdateOnly = rule === null || rule === undefined;
  if (!bounded && !rdateOnly) return null;
  const duration = master.endMs - master.startMs;
  const until = rule instanceof ICAL.Recur && rule.until ? rule.until.toUnixTime() * 1000 : Number.NEGATIVE_INFINITY;
  let last: number | null = null;
  let count = 0;
  // Skipping ahead to the UNTIL is only a shortcut: when it finds no instance (a sparse BYDAY/BYMONTH rule), iterate from the start.
  for (const from of [until, Number.NEGATIVE_INFINITY]) {
    for (const inst of instances(master, Number.MAX_SAFE_INTEGER - DAY_MS, from)) {
      last = inst.startMs;
      count++;
    }
    if (last !== null || from === Number.NEGATIVE_INFINITY) break;
  }
  // The iteration cap ends a series of unbounded length early; do not mistake that for its end.
  if (count >= MAX_STEPS) return null;
  return last === null ? master.endMs : last + duration;
}

/**
 * Whether any instance of the series (the master's own, overrides aside) intersects `[fromMs, toMs)`; stops at the
 * first hit. null when the per-series iteration cap ended the search first. All-day and floating series are
 * compared with a day of slack on both sides (they have no instant).
 */
export function seriesIntersects(master: ResourceEvent, fromMs: number, toMs: number): boolean | null {
  const duration = master.endMs - master.startMs;
  const slack = master.parsed.allDay || master.parsed.timeZone === 'floating' ? DAY_MS : 0;
  const info = { truncated: false };
  for (const inst of instances(master, toMs + slack, fromMs - slack - duration, info)) {
    if (inst.startMs < toMs + slack && Math.max(inst.startMs + duration, inst.startMs + 1) > fromMs - slack) return true;
  }
  return info.truncated ? null : false;
}

/** Resources expanded between two looks at the event loop (a few milliseconds of work). */
const CHUNK_RESOURCES = 25;

/**
 * `expand`, a few resources at a time, with the event loop handed back in between so a big calendar's background
 * refresh does not stall requests. Same result as `expand`.
 */
export async function expandChunked(events: StoredEvent[], from: Date, to: Date, max: number = MAX_OCCURRENCES, info?: ExpandInfo): Promise<Occurrence[]> {
  const groups = new Map<string, StoredEvent[]>();
  for (const row of events) {
    const key = `${row.calendar_id}\u0000${row.uid}`;
    const g = groups.get(key);
    if (g) g.push(row);
    else groups.set(key, [row]);
  }
  const all = [...groups.values()];
  const out: Occurrence[] = [];
  for (let i = 0; i < all.length; i += CHUNK_RESOURCES) {
    out.push(...expand(all.slice(i, i + CHUNK_RESOURCES).flat(), from, to, max, info));
    if (i + CHUNK_RESOURCES < all.length) await new Promise<void>((resolve) => setImmediate(resolve));
  }
  out.sort((a, b) => (a.startUtc < b.startUtc ? -1 : a.startUtc > b.startUtc ? 1 : a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  return out.slice(0, max);
}
