import { describe, expect, it } from 'vitest';
import type { QueryResult } from '@dash/contract';
import { datedDay, datedToEntry } from '../client/format.js';

type Dated = QueryResult<'dated.items'>;
const item = (over: Partial<Dated>): Dated => ({
  id: 'x', kind: 'meal', title: 'T', start: '2026-11-16T18:00:00.000Z', end: null, allDay: true, icon: null, color: null, done: null,
  createdBy: null, creatorLabel: null, href: '?p=x', toggleUrl: null, ...over,
});

describe('all-day dated items sit on the viewer-local day of their instant', () => {
  const cases: Array<[string, string, string, string]> = [
    ['Los Angeles dinner Mon 18:00 local (Tue 02:00Z)', 'America/Los_Angeles', '2026-11-17T02:00:00.000Z', '2026-11-16'],
    ['New York todo Mon 23:59 local (Tue 04:59Z)', 'America/New_York', '2026-11-17T04:59:00.000Z', '2026-11-16'],
    ['Sydney breakfast Tue 08:00 local (Mon 21:00Z)', 'Australia/Sydney', '2026-11-16T21:00:00.000Z', '2026-11-17'],
    ['Berlin dinner', 'Europe/Berlin', '2026-11-16T17:00:00.000Z', '2026-11-16'],
  ];
  for (const [name, zone, start, day] of cases) {
    it(name, () => {
      const i = item({ start });
      expect(datedDay(i, zone)).toBe(day);
      const e = datedToEntry(i, zone, []);
      expect(e.start).toBe(day);
      expect(e.allDay).toBe(true);
      expect(e.end > e.start).toBe(true);
    });
  }

  it('an end on a later local day is kept', () => {
    const e = datedToEntry(item({ start: '2026-11-17T02:00:00.000Z', end: '2026-11-19T02:00:00.000Z' }), 'America/Los_Angeles', []);
    expect([e.start, e.end]).toEqual(['2026-11-16', '2026-11-18']);
  });
});
