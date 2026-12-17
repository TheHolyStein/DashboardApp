export const DAY_MS = 86_400_000;

function formatter(timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone });
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
  }
}

/** `YYYY-MM-DD` of the calendar day `at` falls on in `timeZone`; an unknown zone reads as UTC. */
export function localDate(at: Date, timeZone: string): string {
  const parts = formatter(timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Minutes since local midnight (0..1439) at `at` in `timeZone`. */
export function localMinutes(at: Date, timeZone: string): number {
  const parts = formatter(timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const num = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? '0');
  return (num('hour') % 24) * 60 + num('minute');
}

/** `date` (`YYYY-MM-DD`) shifted by `n` calendar days, by UTC arithmetic (DST-safe). */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** The `count` dates ending at `end`, oldest first. */
export function lastDates(end: string, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) out.push(addDays(end, -i));
  return out;
}
