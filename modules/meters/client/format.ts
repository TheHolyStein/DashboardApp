/** Display helpers (values arrive as integers in thousandths / cents; floats are for display only). */

export const formatMilli = (milli: number, locale: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(milli / 1000);

export function formatMoney(cents: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export const formatDateTime = (iso: string, locale: string, timeZone: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso));

export const formatMonth = (month: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

function offsetMs(ms: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms));
  const g: Record<string, number> = {};
  for (const p of parts) if (p.type !== 'literal') g[p.type] = Number(p.value);
  return Date.UTC(g['year'] ?? 1970, (g['month'] ?? 1) - 1, g['day'] ?? 1, g['hour'] ?? 0, g['minute'] ?? 0, g['second'] ?? 0) - Math.floor(ms / 1000) * 1000;
}

/** `YYYY-MM-DDTHH:mm` wall time in `zone` to an ISO UTC string; null when malformed. */
export function wallToIso(local: string, zone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  const first = guess - offsetMs(guess, zone);
  return new Date(guess - offsetMs(first, zone)).toISOString();
}

/** Decimal input as typed ("12,5") to the form the server accepts. */
export const normalizeDecimal = (text: string): string => text.trim().replace(',', '.');
