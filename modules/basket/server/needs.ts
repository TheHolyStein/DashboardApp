import type { HostServices, QueryResult } from '@dash/contract';
import type { TripRow } from './items.js';

export type Need = QueryResult<'shopping.needs'>;
export type Preset = 'today' | 'thisWeek' | 'nextWeek' | 'thisMonth' | 'custom';
export const PRESETS: [Preset, ...Preset[]] = ['today', 'thisWeek', 'nextWeek', 'thisMonth', 'custom'];

export interface TripRange {
  /** UTC ISO, half-open. */
  from: string;
  to: string;
  /** Local civil dates, inclusive. */
  fromDate: string;
  toDate: string;
}

type Ymd = { y: number; m: number; d: number };
const DAY = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const isDate = (s: string): boolean => {
  const m = DATE.exec(s);
  if (!m) return false;
  const t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return t.getUTCMonth() === Number(m[2]) - 1 && t.getUTCDate() === Number(m[3]);
};

/** A zone name Intl accepts, else UTC. */
export function safeZone(tz: string | undefined | null): string {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

function partsIn(ms: number, timeZone: string): Record<string, number> {
  const out: Record<string, number> = {};
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  for (const p of fmt.formatToParts(new Date(ms))) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out;
}

function offsetMs(ms: number, timeZone: string): number {
  const p = partsIn(ms, timeZone);
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** UTC instant of local midnight at the start of the civil date. */
function startOfDay({ y, m, d }: Ymd, timeZone: string): number {
  const guess = Date.UTC(y, m - 1, d);
  const t = guess - offsetMs(guess, timeZone);
  return guess - offsetMs(t, timeZone); // second pass settles dates next to a DST change
}

function addDays({ y, m, d }: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(y, m - 1, d) + n * DAY);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

const fmt = ({ y, m, d }: Ymd): string => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const parse = (s: string): Ymd => {
  const m = DATE.exec(s)!;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
};

/** The trip's range as UTC instants, from the trip's local dates in the given zone (weeks start Monday). */
export function tripRange(trip: Pick<TripRow, 'preset' | 'from_date' | 'to_date'>, now: Date, zone: string): TripRange {
  const p = partsIn(now.getTime(), zone);
  const today: Ymd = { y: p.year!, m: p.month!, d: p.day! };
  let first = today;
  let last = today;
  if (trip.preset === 'thisWeek' || trip.preset === 'nextWeek') {
    const dow = new Date(Date.UTC(today.y, today.m - 1, today.d)).getUTCDay();
    first = addDays(today, -((dow + 6) % 7) + (trip.preset === 'nextWeek' ? 7 : 0));
    last = addDays(first, 6);
  } else if (trip.preset === 'thisMonth') {
    first = { y: today.y, m: today.m, d: 1 };
    last = addDays({ y: today.y, m: today.m + 1, d: 1 }, -1);
  } else if (trip.preset === 'custom' && trip.from_date && trip.to_date && isDate(trip.from_date) && isDate(trip.to_date)) {
    first = parse(trip.from_date);
    last = fmt(parse(trip.to_date)) < fmt(first) ? first : parse(trip.to_date);
  }
  return {
    from: new Date(startOfDay(first, zone)).toISOString(),
    to: new Date(startOfDay(addDays(last, 1), zone)).toISOString(),
    fromDate: fmt(first),
    toDate: fmt(last),
  };
}

export type Stock = QueryResult<'pantry.stock'>;

/** What the household has at home, as the user (no grant on the pantry = nothing). A failing pantry never blocks the basket. */
export async function fetchStock(host: HostServices, userId: string): Promise<{ stock: Stock[]; failed: boolean }> {
  try {
    const answer = await host.query('pantry.stock', {}, { as: userId });
    return { stock: answer.items, failed: answer.failed.length > 0 };
  } catch {
    return { stock: [], failed: true };
  }
}

/** What the providers know for the range, as the user; `failed` lists providers that threw or timed out. */
export async function fetchNeeds(host: HostServices, userId: string, range: TripRange): Promise<{ needs: Need[]; failed: string[] }> {
  const answer = await host.query('shopping.needs', { from: range.from, to: range.to }, { as: userId });
  return { needs: answer.items, failed: answer.failed };
}
