// Pure date, shuffle and streak helpers. No clock access: callers pass `Date`/day strings.

/** `YYYY-MM-DD` of an instant in an IANA zone (falls back to UTC for an unknown zone). */
export function localDay(at: Date, timeZone: string): string {
  const fmt = (tz: string): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  try {
    return fmt(timeZone);
  } catch {
    return fmt('UTC');
  }
}

const DAY_MS = 86_400_000;
const epochDay = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const fromEpochDay = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);

export function addDays(day: string, n: number): string {
  return fromEpochDay(epochDay(day) + n);
}

export function dayNumber(day: string): number {
  return epochDay(day);
}

/** FNV-1a 32-bit. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic Fisher-Yates shuffle seeded by a string (mulberry32). Returns a new array. */
export function shuffled<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  let a = hash32(seed);
  const rand = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Consecutive days with a correct answer, ending today, or yesterday while today is still open/unanswered. */
export function streak(correctDays: ReadonlySet<string>, today: string): number {
  let day = correctDays.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (correctDays.has(day)) {
    n += 1;
    day = addDays(day, -1);
  }
  return n;
}
