import { describe, expect, it } from 'vitest';
import { minutesByDay } from '../server/sessions.js';
import { lastDays, localDay, sinceDay } from '../server/time.js';

// Europe/Berlin moves its clocks on 29 Mar 2026 at 01:00 UTC (02:00 CET becomes 03:00 CEST).
describe('stats day buckets across the Europe/Berlin DST change', () => {
  it('lastDays keeps calendar days across the change', () => {
    expect(lastDays('2026-03-30', 3)).toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
  });

  it('buckets sessions by their local calendar day, not by 24-hour offsets', () => {
    const rows = [
      { startedAt: '2026-03-28T23:30:00.000Z', minutes: 25 }, // 00:30 CET on 29 Mar
      { startedAt: '2026-03-29T00:30:00.000Z', minutes: 25 }, // 01:30 CET on 29 Mar, before the jump
      { startedAt: '2026-03-29T22:30:00.000Z', minutes: 25 }, // 00:30 CEST on 30 Mar
    ];
    expect(minutesByDay(rows, lastDays('2026-03-30', 3), 'Europe/Berlin')).toEqual([
      { date: '2026-03-28', minutes: 0 },
      { date: '2026-03-29', minutes: 50 },
      { date: '2026-03-30', minutes: 25 },
    ]);
  });

  it('the query lower bound covers a session just after local midnight east of UTC', () => {
    expect(localDay(new Date('2026-03-28T23:30:00.000Z'), 'Europe/Berlin')).toBe('2026-03-29');
    expect(Date.parse(sinceDay('2026-03-29'))).toBeLessThanOrEqual(Date.parse('2026-03-28T23:30:00.000Z'));
  });
});
