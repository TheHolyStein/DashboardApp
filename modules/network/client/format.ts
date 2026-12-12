import { formatDateTime as uiFormatDateTime } from '@dash/ui';

const unit = (locale: string, u: string, digits = 0): Intl.NumberFormat =>
  new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'narrow', maximumFractionDigits: digits });

export const formatMs = (v: number, locale: string): string => unit(locale, 'millisecond', 1).format(v);
export const formatRate = (v: number, locale: string): string => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(v) + '\u202fMbit/s';
export const formatPercent = (v: number, locale: string): string => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(v) + ' %';

/** "1 h 5 min": the two largest non-zero units of `ms`, locale-formatted; "0 s" for nothing. */
export function formatDuration(ms: number, locale: string): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const parts: Array<[number, string]> = [
    [Math.floor(total / 86400), 'day'],
    [Math.floor((total % 86400) / 3600), 'hour'],
    [Math.floor((total % 3600) / 60), 'minute'],
    [total % 60, 'second'],
  ];
  const used = parts.filter(([n]) => n > 0).slice(0, 2);
  if (used.length === 0) return unit(locale, 'second').format(0);
  return used.map(([n, u]) => unit(locale, u).format(n)).join(' ');
}

export function formatDateTime(iso: string, locale: string, timeZone: string): string {
  return uiFormatDateTime(iso, { locale, timeZone, style: 'datetime' });
}

export const RANGES = [
  { id: '1h', ms: 3_600_000, key: 'm.network.range.1h', label: '1 h' },
  { id: '24h', ms: 86_400_000, key: 'm.network.range.24h', label: '24 h' },
  { id: '7d', ms: 7 * 86_400_000, key: 'm.network.range.7d', label: '7 d' },
  { id: '30d', ms: 30 * 86_400_000, key: 'm.network.range.30d', label: '30 d' },
  { id: '1y', ms: 365 * 86_400_000, key: 'm.network.range.1y', label: '1 y' },
] as const;
export type RangeId = (typeof RANGES)[number]['id'];
