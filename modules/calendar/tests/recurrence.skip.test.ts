import { describe, expect, it } from 'vitest';
import { expand } from '../server/recurrence.js';
import { stored } from './helpers.js';

const series = (rule: string, start = '20200106T090000'): string =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//T//EN', 'BEGIN:VEVENT', 'UID:s', 'DTSTAMP:20200101T000000Z', `DTSTART;TZID=Europe/Berlin:${start}`, `DTEND;TZID=Europe/Berlin:${start.slice(0, 9)}100000`, `RRULE:${rule}`, 'SUMMARY:S', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');

const day = (iso: string): string => iso.slice(0, 10);
const occurrences = (rule: string, from: string, to: string, start?: string): string[] =>
  expand([stored(series(rule, start), 's')], new Date(from), new Date(to)).map((o) => `${day(o.startUtc)}T${o.startUtc.slice(11, 16)}`);

describe('skipping ahead in old DAILY and WEEKLY series', () => {
  it('weekly BYDAY with the series starting mid-week keeps the whole week', () => {
    // 2020-01-08 is a Wednesday; the window starts years later, so the iterator skips ahead
    expect(occurrences('FREQ=WEEKLY;BYDAY=MO,WE,FR', '2027-01-11T00:00:00Z', '2027-01-18T00:00:00Z', '20200108T090000')).toEqual([
      '2027-01-11T08:00', // Mon 09:00 Berlin
      '2027-01-13T08:00',
      '2027-01-15T08:00',
    ]);
  });

  it('weekly INTERVAL=2 keeps its phase', () => {
    // Mondays from 2020-01-06 every second week: 2027-01-04 is week 366 (even), so 01-04 and 01-18 yes, 01-11 no
    expect(occurrences('FREQ=WEEKLY;INTERVAL=2', '2027-01-01T00:00:00Z', '2027-01-25T00:00:00Z')).toEqual(['2027-01-04T08:00', '2027-01-18T08:00']);
  });

  it('daily INTERVAL=3 keeps its phase across DST changes', () => {
    const from = Date.UTC(2027, 2, 20);
    const expected: string[] = [];
    for (let d = Date.UTC(2020, 0, 6), n = 0; d < Date.UTC(2027, 3, 5); d += 86_400_000, n++) {
      if (n % 3 === 0 && d >= from) {
        // 09:00 Berlin: 08:00Z in winter, 07:00Z in summer (DST starts 2027-03-28)
        expected.push(`${new Date(d).toISOString().slice(0, 10)}T${d >= Date.UTC(2027, 2, 28) ? '07:00' : '08:00'}`);
      }
    }
    expect(occurrences('FREQ=DAILY;INTERVAL=3', '2027-03-20T00:00:00Z', '2027-04-05T00:00:00Z')).toEqual(expected);
  });

  it('a COUNT rule is not skipped (its count starts at the beginning)', () => {
    expect(occurrences('FREQ=WEEKLY;COUNT=3', '2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z')).toEqual([]);
    expect(occurrences('FREQ=WEEKLY;COUNT=3', '2020-01-01T00:00:00Z', '2020-02-01T00:00:00Z')).toHaveLength(3);
  });
});
