import { describe, expect, it } from 'vitest';
import { computeStats, type SessionRow } from '../server/stats.js';
import { lastDays, localDay, sinceDay } from '../server/time.js';

const row = (iso: string, minutes = 25, label: string | null = null): SessionRow => ({ startedAt: iso, minutes, label });

describe('time helpers', () => {
  it('local day follows the zone and falls back to UTC', () => {
    const d = new Date('2026-01-01T23:30:00Z');
    expect(localDay(d, 'Asia/Kolkata')).toBe('2026-01-02');
    expect(localDay(d, 'Nope/Zone')).toBe('2026-01-01');
  });
  it('lastDays and sinceDay', () => {
    expect(lastDays('2026-03-01', 3)).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
    expect(sinceDay('2026-03-01')).toBe('2026-02-28T00:00:00.000Z');
  });
});

describe('computeStats', () => {
  const rows = [
    row('2026-01-05T10:00:00Z', 25, 'A'),
    row('2026-01-05T11:00:00Z', 25, 'A'),
    row('2026-01-04T10:00:00Z', 25, 'B'),
    row('2026-01-04T11:00:00Z', 25),
    row('2026-01-02T10:00:00Z', 25), // gap on the 3rd
    row('2025-12-01T10:00:00Z', 50, 'A'), // too old for labels
  ];

  it('counts minutes and rounds per day, zero filled', () => {
    const s = computeStats(rows, '2026-01-05', 'UTC', 4, 2);
    expect(s.days).toEqual([
      { date: '2026-01-02', minutes: 25, rounds: 1 },
      { date: '2026-01-03', minutes: 0, rounds: 0 },
      { date: '2026-01-04', minutes: 50, rounds: 2 },
      { date: '2026-01-05', minutes: 50, rounds: 2 },
    ]);
    expect(s.today).toEqual({ rounds: 2, goal: 2 });
  });

  it('streak counts consecutive goal days and breaks on a missed day', () => {
    expect(computeStats(rows, '2026-01-05', 'UTC', 1, 2).streak).toBe(2);
  });

  it('an unmet today does not break a streak that ends yesterday', () => {
    expect(computeStats(rows.slice(2), '2026-01-05', 'UTC', 1, 2).streak).toBe(1);
    expect(computeStats([], '2026-01-05', 'UTC', 1, 1).streak).toBe(0);
  });

  it('minutes per label over 7 days, sorted, unlabeled left out', () => {
    expect(computeStats(rows, '2026-01-05', 'UTC', 1, 2).labels).toEqual([
      { label: 'A', minutes: 50 },
      { label: 'B', minutes: 25 },
    ]);
  });

  it('buckets by the owner zone', () => {
    const s = computeStats([row('2026-01-04T20:00:00Z')], '2026-01-05', 'Asia/Kolkata', 1, 1);
    expect(s.days[0]).toMatchObject({ date: '2026-01-05', rounds: 1 });
  });
});
