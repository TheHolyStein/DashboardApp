import ICAL from 'ical.js';
import { describe, expect, it } from 'vitest';
import { expand } from '../server/recurrence.js';
import { readResource, toVEvent, type EventInput } from '../server/ical.js';
import { ianaOffset, ianaTransitions, intlVTimezone } from '../server/zones.js';
import { stored } from './helpers.js';

const NOW = new Date('2027-01-05T10:00:00.000Z');
const hourly = (start: string, rrule: string, tz = 'UTC'): EventInput => ({ title: 'H', start, end: start.replace(/T(\d\d)/, (_m, h: string) => `T${String(Number(h)).padStart(2, '0')}`), allDay: false, timeZone: tz, rrule });

describe('recurrence limits (wave-1 debt B1)', () => {
  it('an old hourly series still yields occurrences in a window years later', () => {
    const ics = toVEvent(hourly('2015-01-01T00:00:00', 'FREQ=HOURLY'), 'h1', NOW);
    const info = { truncated: false };
    const occ = expand([stored(ics, 'h1')], new Date('2027-03-01T00:00:00Z'), new Date('2027-03-02T00:00:00Z'), 2000, info);
    // 2015 to 2027 is ~105k hourly steps, more than the iteration cap; skipping ahead keeps the phase.
    expect(occ.map((o) => o.startUtc.slice(11, 13))).toEqual(Array.from({ length: 24 }, (_v, h) => String(h).padStart(2, '0')));
    expect(info.truncated).toBe(false);
  });

  it('reports truncation by max and by the window cap', () => {
    const ics = toVEvent(hourly('2027-01-01T00:00:00', 'FREQ=HOURLY'), 'h2', NOW);
    const a = { truncated: false };
    expect(expand([stored(ics, 'h2')], new Date('2027-01-01T00:00:00Z'), new Date('2027-01-10T00:00:00Z'), 10, a)).toHaveLength(10);
    expect(a.truncated).toBe(true);
    const b = { truncated: false };
    expand([stored(ics, 'h2')], new Date('2027-01-01T00:00:00Z'), new Date('2029-01-10T00:00:00Z'), 5, b);
    expect(b.truncated).toBe(true);
  });

  it('rejects MINUTELY / SECONDLY rules and huge COUNTs', () => {
    expect(() => toVEvent(hourly('2027-01-01T00:00:00', 'FREQ=MINUTELY'), 'm', NOW)).not.toThrow(); // building is lenient ...
    const ics = toVEvent(hourly('2027-01-01T00:00:00', 'FREQ=MINUTELY'), 'm', NOW);
    expect(() => readResource(ics)).toThrow(/below hourly/); // ... reading (every upsert path) is not
    expect(() => readResource(toVEvent(hourly('2027-01-01T00:00:00', 'FREQ=SECONDLY;COUNT=5'), 's', NOW))).toThrow(/below hourly/);
    expect(() => readResource(toVEvent(hourly('2027-01-01T00:00:00', 'FREQ=DAILY;COUNT=100000'), 'c', NOW))).toThrow(/COUNT/);
  });
});

/** Max disagreement (hours away from every transition) between a VTIMEZONE and Intl. */
function mismatches(tz: string, from: number, to: number, rules: boolean): number {
  const text = intlVTimezone(tz, from, to, rules);
  const comp = ICAL.parse(`BEGIN:VCALENDAR\r\n${text}\r\nEND:VCALENDAR`) as unknown as [string, unknown[], unknown[][]];
  const zone = new ICAL.Timezone(new ICAL.Component(comp[2][0] as never));
  const near = ianaTransitions(tz, from - 1, to + 1).map((t) => t.atMs);
  let bad = 0;
  for (let t = Date.UTC(from, 0, 2); t < Date.UTC(to, 11, 30); t += 3_600_000) {
    if (near.some((x) => Math.abs(x - t) <= 12 * 3_600_000)) continue; // ical.js reads the instant as wall time around a change
    const d = new Date(t);
    const tm = ICAL.Time.fromData({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours() }, ICAL.Timezone.utcTimezone);
    if (zone.utcOffset(tm) !== ianaOffset(tz, t)) bad++;
  }
  return bad;
}

describe('intlVTimezone matches Intl (wave-1 debt B2)', () => {
  for (const rules of [false, true]) {
    it(`Cairo 2021-2026 (DST abolished 2015, back 2023), rules=${String(rules)}`, () => {
      expect(mismatches('Africa/Cairo', 2021, 2026, rules)).toBe(0);
      expect(mismatches('Africa/Cairo', 2023, 2025, rules)).toBe(0);
    });
    it(`Berlin 2024-2026, rules=${String(rules)}: the first summer is DST`, () => {
      expect(mismatches('Europe/Berlin', 2024, 2026, rules)).toBe(0);
    });
    it(`Casablanca 2022-2024, rules=${String(rules)}`, () => {
      expect(mismatches('Africa/Casablanca', 2022, 2024, rules)).toBe(0);
    });
  }
});

describe('toVEvent VTIMEZONE reaches past year + 2 for a series (B3)', () => {
  it('Casablanca series: offsets in 2045 still follow Intl', () => {
    const input: EventInput = { title: 'C', start: '2026-03-01T09:00:00', end: '2026-03-01T10:00:00', allDay: false, timeZone: 'Africa/Casablanca', rrule: 'FREQ=WEEKLY' };
    const ics = toVEvent(input, 'c1', NOW);
    const res = readResource(ics);
    const zone = res.root.getTimeZoneByID('Africa/Casablanca');
    expect(zone).toBeTruthy();
    const probe = (iso: string): number => {
      const d = new Date(iso);
      return zone!.utcOffset(ICAL.Time.fromData({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: 12 }, ICAL.Timezone.utcTimezone));
    };
    for (const iso of ['2040-01-15T12:00:00Z', '2045-03-10T12:00:00Z', '2048-09-20T12:00:00Z']) {
      expect(probe(iso), iso).toBe(ianaOffset('Africa/Casablanca', Date.parse(iso)));
    }
  });
});
