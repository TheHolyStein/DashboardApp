/** "12 %" with the user's locale; the value is already 0..100. */
export function formatPct(v: number, locale?: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(v / 100);
}

export function formatTemp(c: number | null, locale?: string): string {
  return c === null ? '-' : `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(c)} °C`;
}

export function formatNumber(v: number, locale?: string, digits = 1): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(v);
}

/** Uptime as whole days and hours ("3d 2h"), or hours and minutes under a day. */
export function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${m}m`;
}

export function formatDateTime(iso: string, locale?: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso));
}
