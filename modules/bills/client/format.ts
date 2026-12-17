import type { Translate } from '@dash/contract';
import type { Cadence } from '../manifest.js';
import { currencyDigits } from '../currency.js';

/** Money from integer cents with the user's locale and the bill's currency. Never throws on an odd currency code. */
export function formatMoney(locale: string, cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 10 ** currencyDigits(currency));
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

/** A local calendar date `YYYY-MM-DD` shown in the locale (the date itself has no zone). */
export function formatDay(locale: string, date: string, withYear = false): string {
  const at = Date.parse(`${date}T12:00:00Z`);
  if (Number.isNaN(at)) return date;
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }).format(at);
}

/** "12,50" / "12.5" / "1 234.00" to minor units (cents) of a currency with `digits` decimals; null when it is not a plain amount. */
export function toCents(input: string, digits = 2): number | null {
  const s = input.trim().replace(/\s/g, '').replace(',', '.');
  if (!(digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`)).test(s)) return null;
  const [whole = '0', frac = ''] = s.split('.');
  return Number(whole) * 10 ** digits + Number(frac.padEnd(digits, '0') || '0');
}

export const fromCents = (cents: number, digits = 2): string => (cents / 10 ** digits).toFixed(digits);

export function dueWords(t: Translate, days: number): string {
  if (days < 0) return t('m.bills.overdue', 'Overdue by {n} days', { n: -days });
  if (days === 0) return t('m.bills.dueToday', 'Due today');
  if (days === 1) return t('m.bills.dueTomorrow', 'Due tomorrow');
  return t('m.bills.dueIn', 'Due in {n} days', { n: days });
}

export function cadenceLabels(t: Translate): Record<Cadence, string> {
  return {
    weekly: t('m.bills.cadence.weekly', 'Weekly'),
    monthly: t('m.bills.cadence.monthly', 'Monthly'),
    quarterly: t('m.bills.cadence.quarterly', 'Every 3 months'),
    yearly: t('m.bills.cadence.yearly', 'Yearly'),
  };
}
