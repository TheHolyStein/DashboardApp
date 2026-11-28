const DAY_MS = 86_400_000;

/** The calendar day (YYYY-MM-DD) of `date` in `timeZone`; an unknown zone falls back to UTC. */
export function localDay(date: Date, timeZone: string): string {
  const format = (zone: string): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  try {
    return format(timeZone);
  } catch {
    return format('UTC');
  }
}

/** The `days` calendar days ending with `today` (YYYY-MM-DD), oldest first. */
export function lastDays(today: string, days: number): string[] {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  return Array.from({ length: days }, (_, i) =>
    new Date(Date.UTC(y, m - 1, d - (days - 1 - i))).toISOString().slice(0, 10),
  );
}

/** Start of a calendar day (UTC midnight) minus one day: a safe lower bound for any zone when selecting rows. */
export function sinceDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) - DAY_MS).toISOString();
}
