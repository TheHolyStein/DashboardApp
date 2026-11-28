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
      return zone.utcOffset(ICAL.Time.fromData({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: 12 }, ICAL.Timezone.utcTimezone));
    };
    for (const iso of ['2040-01-15T12:00:00Z', '2045-03-10T12:00:00Z', '2048-09-20T12:00:00Z']) {
      expect(probe(iso), iso).toBe(ianaOffset('Africa/Casablanca', Date.parse(iso)));
    }
  });
});

describe('all-day and floating events by wall date in the viewer zone (B4)', () => {
  const allDay = (): string => toVEvent({ title: 'Holiday', start: '2027-06-10', end: '2027-06-11', allDay: true, timeZone: 'floating' }, 'ad1', NOW);
  const walk = (): string => toVEvent({ title: 'Walk', start: '2027-06-10T23:30:00', end: '2027-06-11T00:30:00', allDay: false, timeZone: 'floating' }, 'fl1', NOW);
  const run = (ics: string, uid: string, from: string, to: string, timeZone?: string): number =>
    expand([stored(ics, uid)], new Date(from), new Date(to), 2000, timeZone === undefined ? undefined : { truncated: false, timeZone }).length;

  it('Auckland (UTC+12) viewing June 10 local: window 2027-06-09T12:00Z .. 2027-06-10T12:00Z', () => {
    expect(run(allDay(), 'ad1', '2027-06-09T12:00:00Z', '2027-06-10T12:00:00Z', 'Pacific/Auckland')).toBe(1);
    // The same window read as UTC would miss neither; the next local day must not show it.
    expect(run(allDay(), 'ad1', '2027-06-10T12:00:00Z', '2027-06-11T12:00:00Z', 'Pacific/Auckland')).toBe(0);
    expect(run(allDay(), 'ad1', '2027-06-08T12:00:00Z', '2027-06-09T12:00:00Z', 'Pacific/Auckland')).toBe(0);
  });
  it('Los Angeles (UTC-7) viewing June 10 local: window 2027-06-10T07:00Z .. 2027-06-11T07:00Z', () => {
    expect(run(allDay(), 'ad1', '2027-06-10T07:00:00Z', '2027-06-11T07:00:00Z', 'America/Los_Angeles')).toBe(1);
    // June 9 local ends 2027-06-10T07:00Z: UTC overlap with the all-day date's midnight-UTC would wrongly include it.
    expect(run(allDay(), 'ad1', '2027-06-09T07:00:00Z', '2027-06-10T07:00:00Z', 'America/Los_Angeles')).toBe(0);
    expect(run(allDay(), 'ad1', '2027-06-11T07:00:00Z', '2027-06-12T07:00:00Z', 'America/Los_Angeles')).toBe(0);
  });
  it('a floating timed event sits on its wall clock for every viewer', () => {
    // 23:30 June 10 wall: Berlin June 10 local (2027-06-09T22:00Z .. 06-10T22:00Z) contains it, June 11 local does not.
    expect(run(walk(), 'fl1', '2027-06-09T22:00:00Z', '2027-06-10T22:00:00Z', 'Europe/Berlin')).toBe(1);
    expect(run(walk(), 'fl1', '2027-06-10T22:00:00Z', '2027-06-11T22:00:00Z', 'Europe/Berlin')).toBe(1); // it runs to 00:30 on June 11
    expect(run(walk(), 'fl1', '2027-06-11T22:00:00Z', '2027-06-12T22:00:00Z', 'Europe/Berlin')).toBe(0);
    expect(run(walk(), 'fl1', '2027-06-09T07:00:00Z', '2027-06-10T07:00:00Z', 'America/Los_Angeles')).toBe(0);
  });
});

describe('ICS abuse limits (B5)', () => {
  const wrap = (body: string): string => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//T//EN\r\n${body}END:VCALENDAR\r\n`;
  const ve = (uid: string, extra = ''): string => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20270101T000000Z\r\nDTSTART:20270601T100000Z\r\nDTEND:20270601T110000Z\r\n${extra}END:VEVENT\r\n`;

  it('size is counted in bytes, not UTF-16 units', () => {
    const big = wrap(ve('u', `SUMMARY:${'€'.repeat(400_000)}\r\n`)); // ~1.2 MB as UTF-8, 400k as UTF-16
    expect(big.length).toBeLessThan(1_000_000);
    expect(() => readResource(big)).toThrow(/too large/);
  });
  it('caps components per resource, RRULEs per event and EXDATEs per event', () => {
    const many = wrap(Array.from({ length: 1001 }, (_v, i) => ve('same', `RECURRENCE-ID:2027-06-${String(1 + (i % 28)).padStart(2, '0')}\r\n`)).join(''));
    expect(() => readResource(many)).toThrow(/at most 1000/);
    expect(() => readResource(wrap(ve('r', 'RRULE:FREQ=DAILY\r\nRRULE:FREQ=WEEKLY\r\n')))).toThrow(/more than one RRULE/);
    const ex = Array.from({ length: 2001 }, (_v, i) => `EXDATE:2027${String(1 + (i % 12)).padStart(2, '0')}0${1 + (i % 9)}T100000Z\r\n`).join('');
    expect(() => readResource(wrap(ve('e', 'RRULE:FREQ=DAILY\r\n' + ex)))).toThrow(/too many/);
  });
  it('a file mentioning 1970 and 2100 does not build a zone table for 130 years', () => {
    const ics = wrap(`BEGIN:VEVENT\r\nUID:z\r\nDTSTAMP:20270101T000000Z\r\nDTSTART;TZID=Europe/Berlin:19700101T100000\r\nDTEND;TZID=Europe/Berlin:19700101T110000\r\nRDATE;TZID=Europe/Berlin:21000101T100000\r\nEND:VEVENT\r\n`);
    const t0 = performance.now();
    const res = readResource(ics);
    expect(res.events).toHaveLength(1);
    expect(performance.now() - t0).toBeLessThan(5000); // loose: ~60 years of lookups, not 130
  });
  it('expand reads an unchanged stored resource once (cached by etag)', () => {
    const ics = toVEvent({ title: 'W', start: '2027-01-01T08:00:00', end: '2027-01-01T09:00:00', allDay: false, timeZone: 'Europe/Berlin', rrule: 'FREQ=DAILY' }, 'cache1', NOW);
    const row = { ...stored(ics, 'cache1'), etag: 'e1' };
    const a = expand([row], new Date('2027-02-01T00:00:00Z'), new Date('2027-02-03T00:00:00Z'));
    const b = expand([{ ...row, ics: 'garbage' }], new Date('2027-02-01T00:00:00Z'), new Date('2027-02-03T00:00:00Z'));
    expect(b).toEqual(a); // same etag: the cached parse is used, the (now corrupt) text is not read again
    expect(expand([{ ...row, etag: 'e2', ics: 'garbage' }], new Date('2027-02-01T00:00:00Z'), new Date('2027-02-03T00:00:00Z'))).toEqual([]);
  });
});
