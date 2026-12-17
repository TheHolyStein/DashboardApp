import { describe, expect, it } from 'vitest';
import { analyse, consumedBetween, deltasOf, segmentsOf, type Rd } from '../server/analysis.js';
import { costCents, formatScaled, mulDiv, parseScaled } from '../server/decimal.js';
import { monthStart } from '../server/zone.js';

const rd = (id: string, iso: string, milli: number, replaced = false): Rd => ({ id, atMs: Date.parse(iso), milli, replaced });

describe('decimal', () => {
  it('parses and formats exactly', () => {
    expect(parseScaled('12,345', 3)).toBe(12_345);
    expect(parseScaled('0.1', 3)).toBe(100);
    expect(parseScaled('1.2345', 3)).toBeNull();
    expect(parseScaled('-1', 3)).toBeNull();
    expect(formatScaled(12_300, 3)).toBe('12.3');
    expect(formatScaled(1250, 2, 2)).toBe('12.50');
    expect(costCents(1_000_000, 3245)).toBe(32_450); // 1000 kWh * 0.3245
    expect(mulDiv(9_000_000_000_000, 9_999_999, 3)).toBe(Number((9_000_000_000_000n * 9_999_999n * 2n + 3n) / 6n));
  });
});

describe('zone', () => {
  it('finds month starts across DST', () => {
    expect(new Date(monthStart(2026, 3, 'Europe/Berlin')).toISOString()).toBe('2026-02-28T23:00:00.000Z');
    expect(new Date(monthStart(2026, 4, 'Europe/Berlin')).toISOString()).toBe('2026-03-31T22:00:00.000Z');
    expect(new Date(monthStart(2026, 5, 'Asia/Kolkata')).toISOString()).toBe('2026-04-30T18:30:00.000Z');
  });
});

describe('analysis', () => {
  const zone = 'UTC';
  const pricing = { priceE4: 3000, baseFeeCents: 1000 };

  it('interpolates across month boundaries', () => {
    // 31 days Jan 16 .. Feb 16 12:00, 3100 milli: exactly 100 per day
    const rs = [rd('a', '2026-01-16T00:00:00Z', 0), rd('b', '2026-02-16T00:00:00Z', 3_100)];
    const a = analyse(rs, pricing, Date.parse('2026-03-01T00:00:00Z'), zone);
    const jan = a.months.find((m) => m.month === '2026-01');
    const feb = a.months.find((m) => m.month === '2026-02');
    expect(jan?.milli).toBe(1_600); // 16 days
    expect(feb?.milli).toBe(1_500); // 15 days
    expect(jan?.costCents).toBe(48 + Math.round((1000 * 16) / 31)); // 1.6 units * 0.30 + fee for 16 of 31 days
    expect(a.months).toHaveLength(12);
    expect(a.avgPerDayMilli).toBe(100);
    expect(a.projectedYearMilli).toBe(36_500);
    expect(a.basisDays).toBe(31);
  });

  it('does not count consumption across a replaced meter', () => {
    const rs = [rd('a', '2026-01-01T00:00:00Z', 1_000), rd('b', '2026-01-11T00:00:00Z', 2_000), rd('c', '2026-01-21T00:00:00Z', 50, true), rd('d', '2026-01-31T00:00:00Z', 1_050)];
    expect(segmentsOf(rs)).toHaveLength(2);
    expect(deltasOf(rs)).toEqual([null, 1_000, null, 1_000]);
    const c = consumedBetween(segmentsOf(rs), Date.parse('2026-01-01T00:00:00Z'), Date.parse('2026-02-01T00:00:00Z'));
    expect(c.milli).toBe(2_000);
    expect(c.coveredMs).toBe(20 * 86_400_000);
  });

  it('gives no projection for under a day or a single reading', () => {
    expect(analyse([rd('a', '2026-01-01T00:00:00Z', 5)], pricing, Date.parse('2026-01-02T00:00:00Z'), zone).projectedYearMilli).toBeNull();
    const a = analyse([rd('a', '2026-01-01T00:00:00Z', 5), rd('b', '2026-01-01T06:00:00Z', 6)], pricing, Date.parse('2026-01-02T00:00:00Z'), zone);
    expect(a.avgPerDayMilli).toBeNull();
  });

  it('estimates this month from the recent average', () => {
    const rs = [rd('a', '2026-11-01T00:00:00Z', 0), rd('b', '2026-12-01T00:00:00Z', 3_000)]; // 100/day
    const a = analyse(rs, pricing, Date.parse('2026-12-11T00:00:00Z'), zone);
    expect(a.monthMilli).toBe(1_000);
  });

  it('has no cost without price and fee', () => {
    const rs = [rd('a', '2026-01-01T00:00:00Z', 0), rd('b', '2026-01-31T00:00:00Z', 300)];
    const a = analyse(rs, { priceE4: null, baseFeeCents: 0 }, Date.parse('2026-02-01T00:00:00Z'), zone);
    expect(a.projectedYearCostCents).toBeNull();
    expect(a.months.at(-2)?.costCents).toBeNull();
  });

  it('prorates the base fee by covered time', () => {
    // covers Jan 16..Feb 1 (16 of 31 days), fee 3100 cents, no price
    const rs = [rd('a', '2026-01-16T00:00:00Z', 0), rd('b', '2026-02-01T00:00:00Z', 160)];
    const a = analyse(rs, { priceE4: null, baseFeeCents: 3100 }, Date.parse('2026-03-01T00:00:00Z'), zone);
    expect(a.months.find((m) => m.month === '2026-01')?.costCents).toBe(1600);
    expect(a.projectedYearCostCents).toBe(12 * 3100);
  });
});
