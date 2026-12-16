import type { Translate } from '@dash/contract';
import type { Unit } from '../manifest.js';

/** A calendar date `YYYY-MM-DD` is no instant: format it at noon UTC so no zone shifts it to another day. */
export function formatDay(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}

/** Today's calendar day (YYYY-MM-DD) in `timeZone` for the given clock reading. */
export function todayIn(now: Date, timeZone: string): string {
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(now)) p[part.type] = part.value;
  return `${p['year']}-${p['month']}-${p['day']}`;
}

export function daysUntil(today: string, due: string): number {
  return Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export function dueWords(days: number, t: Translate): string {
  if (days === 0) return t('m.maintenance.due.today', 'Due today');
  if (days === 1) return t('m.maintenance.due.tomorrow', 'Due tomorrow');
  if (days > 1) return t('m.maintenance.due.in', 'Due in {n} days', { n: days });
  if (days === -1) return t('m.maintenance.due.overdue1', 'Overdue by 1 day');
  return t('m.maintenance.due.overdue', 'Overdue by {n} days', { n: -days });
}

export function everyWords(every: number, unit: Unit, t: Translate): string {
  if (every === 1) {
    const one = {
      day: t('m.maintenance.every1.day', 'Every day'),
      week: t('m.maintenance.every1.week', 'Every week'),
      month: t('m.maintenance.every1.month', 'Every month'),
      year: t('m.maintenance.every1.year', 'Every year'),
    };
    return one[unit];
  }
  const many = {
    day: t('m.maintenance.every.day', 'Every {n} days', { n: every }),
    week: t('m.maintenance.every.week', 'Every {n} weeks', { n: every }),
    month: t('m.maintenance.every.month', 'Every {n} months', { n: every }),
    year: t('m.maintenance.every.year', 'Every {n} years', { n: every }),
  };
  return many[unit];
}

/** Known areas get a translated label; anything else is the user's own text. */
export function areaLabel(area: string, t: Translate): { text: string; user: boolean } {
  switch (area) {
    case 'home':
      return { text: t('m.maintenance.area.home', 'Home'), user: false };
    case 'car':
      return { text: t('m.maintenance.area.car', 'Car'), user: false };
    case 'garden':
      return { text: t('m.maintenance.area.garden', 'Garden'), user: false };
    case 'other':
      return { text: t('m.maintenance.area.other', 'Other'), user: false };
    default:
      return { text: area, user: true };
  }
}

export function formatMoney(cents: number, locale: string): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
}

/** "12,50" / "12.5" / "12" -> integer cents; null when blank or not a plain non-negative amount. */
export function parseCents(input: string): number | null | 'invalid' {
  const s = input.trim().replace(',', '.');
  if (s === '') return null;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return 'invalid';
  return Math.round(Number(s) * 100);
}
