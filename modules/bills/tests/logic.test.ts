import { describe, expect, it } from 'vitest';
import { addDays, advance, daysBetween, isValidDate, localDate, midnightMs } from '../server/dates.js';
import { monthlyCents, totalsOf } from '../server/money.js';
import { formatMoney, fromCents, toCents } from '../client/format.js';

describe('dates', () => {
  it('validates real calendar dates only', () => {
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2027-02-29')).toBe(false);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('26-1-1')).toBe(false);
  });

  it('monthly keeps the day-of-month anchor across short months', () => {
    const feb = advance('2027-01-31', 'monthly', 31);
    expect(feb).toBe('2027-02-28');
    const mar = advance(feb, 'monthly', 31);
    expect(mar).toBe('2027-03-31');
    expect(advance('2028-01-31', 'monthly', 31)).toBe('2028-02-29');
  });

  it('weekly, quarterly and yearly (leap day) advance', () => {
    expect(advance('2026-12-28', 'weekly', 28)).toBe('2027-01-04');
    expect(advance('2026-11-30', 'quarterly', 30)).toBe('2027-02-28');
    expect(advance('2028-02-29', 'yearly', 29)).toBe('2029-02-28');
    expect(advance('2029-02-28', 'yearly', 29)).toBe('2030-02-28');
    expect(advance('2026-12-15', 'monthly', 15)).toBe('2027-01-15');
  });

  it('day arithmetic and zones', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(daysBetween('2026-12-12', '2026-12-15')).toBe(3);
    expect(daysBetween('2026-12-12', '2026-12-10')).toBe(-2);
    expect(localDate(new Date('2026-12-12T23:30:00Z'), 'Europe/Berlin')).toBe('2026-12-13');
    expect(new Date(midnightMs('2026-07-01', 'Europe/Berlin')).toISOString()).toBe('2026-06-30T22:00:00.000Z');
    expect(new Date(midnightMs('2026-12-01', 'UTC')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });
});

describe('money', () => {
  it('normalizes to monthly cents, integer rounded', () => {
    expect(monthlyCents(1200, 'weekly')).toBe(5200);
    expect(monthlyCents(1000, 'quarterly')).toBe(333);
    expect(monthlyCents(1999, 'yearly')).toBe(167);
    expect(monthlyCents(5, 'monthly')).toBe(5);
  });

  it('totals per currency and category add up', () => {
    const totals = totalsOf([
      { amountCents: 1000, currency: 'EUR', cadence: 'quarterly', category: 'A' },
      { amountCents: 1000, currency: 'EUR', cadence: 'quarterly', category: 'A' },
      { amountCents: 500, currency: 'EUR', cadence: 'weekly', category: '' },
      { amountCents: 100, currency: 'USD', cadence: 'monthly', category: 'A' },
    ]);
    expect(totals[0]).toEqual({ currency: 'EUR', monthlyCents: 667 + 2167, categories: [{ category: '', cents: 2167 }, { category: 'A', cents: 667 }] });
    expect(totals[1]?.currency).toBe('USD');
  });

  it('parses amounts and formats with locale and currency', () => {
    expect(toCents('12,5')).toBe(1250);
    expect(toCents('1 234.05')).toBe(123405);
    expect(toCents('1.234')).toBeNull();
    expect(toCents('-3')).toBeNull();
    expect(formatMoney('de-DE', 123456, 'EUR')).toBe('1.234,56 €');
    expect(toCents('1234', 0)).toBe(1234);
    expect(toCents('12.5', 0)).toBeNull();
    expect(toCents('1.234', 3)).toBe(1234);
    expect(fromCents(1234, 0)).toBe('1234');
    expect(formatMoney('en', 5000, 'JPY')).toBe('¥5,000');
    expect(formatMoney('en', 1234, 'KWD').replace(/\s/g, ' ')).toBe('KWD 1.234');
    expect(formatMoney('en', 50, 'bad!')).toBe('0.50 bad!');
  });
});
