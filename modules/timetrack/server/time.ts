const DAY_MS = 86_400_000;
const MAX_DAYS = 400;

const safeZone = (timeZone: string): string => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
};

interface Parts {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

function partsOf(ms: number, timeZone: string): Parts {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: safeZone(timeZone),
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const out: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return { y: out['year'] ?? 1970, mo: out['month'] ?? 1, d: out['day'] ?? 1, h: out['hour'] ?? 0, mi: out['minute'] ?? 0, s: out['second'] ?? 0 };
}

/** Offset of `timeZone` from UTC at the instant `ms` (local wall time minus UTC), in ms. */
function offsetMs(ms: number, timeZone: string): number {
  const p = partsOf(ms, timeZone);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

const two = (n: number): string => String(n).padStart(2, '0');

/** The calendar day (YYYY-MM-DD) of `ms` in `timeZone`; an unknown zone falls back to UTC. */
export function localDay(ms: number, timeZone: string): string {
  const p = partsOf(ms, timeZone);
  return `${String(p.y).padStart(4, '0')}-${two(p.mo)}-${two(p.d)}`;
}

/** `YYYY-MM-DDTHH:mm` wall time of `ms` in `timeZone`. */
export function toLocalInput(ms: number, timeZone: string): string {
  const p = partsOf(ms, timeZone);
  return `${String(p.y).padStart(4, '0')}-${two(p.mo)}-${two(p.d)}T${two(p.h)}:${two(p.mi)}`;
}

/** The instant (epoch ms) at which `local` (`YYYY-MM-DDTHH:mm`) is the wall time in `timeZone`. */
export function localToUtc(local: string, timeZone: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return Number.NaN;
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  const first = wall - offsetMs(wall, timeZone);
  return wall - offsetMs(first, timeZone);
}

/** Start (epoch ms) of the calendar day `day` in `timeZone`. */
export function dayStart(day: string, timeZone: string): number {
  return localToUtc(`${day}T00:00`, timeZone);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** The `days` calendar days ending with `today`, oldest first. */
export function lastDays(today: string, days: number): string[] {
  return Array.from({ length: days }, (_, i) => addDays(today, -(days - 1 - i)));
}

/** Monday of the ISO week containing `day`. */
export function isoWeekStart(day: string): string {
  const dow = new Date(`${day}T00:00:00.000Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((dow + 6) % 7));
}

/** A UTC lower bound, safe for any zone, for selecting rows that end on or after `day`. */
export function sinceDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) - DAY_MS).toISOString();
}

/** Splits [startMs, endMs) by local calendar day of `timeZone`. */
export function splitByDay(startMs: number, endMs: number, timeZone: string): Array<{ day: string; ms: number }> {
  const out: Array<{ day: string; ms: number }> = [];
  if (!(endMs > startMs)) return out;
  let cur = startMs;
  let day = localDay(cur, timeZone);
  for (let i = 0; i < MAX_DAYS && cur < endMs; i++) {
    const next = addDays(day, 1);
    const boundary = dayStart(next, timeZone);
    const stop = boundary > cur ? Math.min(endMs, boundary) : endMs;
    out.push({ day, ms: stop - cur });
    cur = stop;
    day = next;
  }
  if (cur < endMs) out.push({ day, ms: endMs - cur });
  return out;
}
