import { afterEach, describe, expect, it, vi } from 'vitest';
import ICAL from 'ical.js';
import { readResource, ResourceLimitError, splitFeed } from '../server/ical.js';
import { cachedResource, expand } from '../server/recurrence.js';
import { stored } from './helpers.js';

const ve = (uid: string, rule: string): string =>
  `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20270101T000000Z\r\nDTSTART:20270601T100000Z\r\nDTEND:20270601T110000Z\r\nSUMMARY:${uid}\r\nRRULE:${rule}\r\nEND:VEVENT\r\n`;
const cal = (...b: string[]): string => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//T//EN\r\n${b.join('')}END:VCALENDAR\r\n`;

// Each of these made ical.js 2 loop forever inside one next(): one such event froze the whole server.
const HANGING = [
  'FREQ=DAILY;BYMONTHDAY=-1',
  'FREQ=HOURLY;BYMONTHDAY=-1',
  'FREQ=DAILY;INTERVAL=3;BYDAY=FR,SU;BYMONTHDAY=-1;UNTIL=20290223',
  'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30',
  'FREQ=DAILY;BYMONTHDAY=31;BYMONTH=2',
  'FREQ=DAILY;BYMONTHDAY=0',
  'FREQ=DAILY;BYWEEKNO=-1',
  'FREQ=WEEKLY;BYWEEKNO=2',
  'FREQ=DAILY;BYDAY=1MO',
  'FREQ=HOURLY;BYDAY=-1FR',
  'FREQ=YEARLY;BYMONTH=4,9,5;BYDAY=5TH,-5TH;BYSETPOS=3,8;WKST=MO',
  'FREQ=YEARLY;BYMONTH=11,6,7;BYDAY=2SA;BYSETPOS=7,5,-9;WKST=MO;COUNT=4',
];
// ical.js throws on these during expansion: refused when read, not on every range read.
const THROWING = [
  'FREQ=DAILY;BYYEARDAY=100',
  'FREQ=WEEKLY;BYMONTHDAY=15',
  'FREQ=MONTHLY;BYWEEKNO=2',
  'FREQ=YEARLY;BYMONTH=10;BYMONTHDAY=30;BYYEARDAY=102',
  'FREQ=YEARLY;BYMONTHDAY=-15;BYWEEKNO=-22,12',
  'FREQ=MONTHLY;BYMONTHDAY=3;BYDAY=2WE',
];
const FINE = [
  'FREQ=DAILY;BYMONTHDAY=1,15',
  'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=29',
  'FREQ=HOURLY;BYDAY=MO;BYMONTH=3;BYMONTHDAY=13',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE',
  'FREQ=MONTHLY;BYMONTHDAY=-1',
  'FREQ=MONTHLY;BYDAY=-1FR',
  'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
  'FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO',
  'FREQ=YEARLY;BYYEARDAY=1,-1',
];

describe('rules ical.js cannot expand are refused when read', () => {
  it.each([...HANGING, ...THROWING])('refuses %s', (rule) => {
    expect(() => readResource(cal(ve('x', rule)))).toThrow(ResourceLimitError);
  });

  it('an out-of-range value is refused as well (ical.js already fails to parse it)', () => {
    expect(() => readResource(cal(ve('x', 'FREQ=DAILY;BYHOUR=25')))).toThrow(/BYHOUR/);
  });

  it.each(FINE)('accepts and expands %s', (rule) => {
    const ics = cal(ve('x', rule));
    expect(() => readResource(ics)).not.toThrow();
    expect(expand([stored(ics, 'x')], new Date('2027-06-01T00:00:00Z'), new Date('2029-06-01T00:00:00Z')).length).toBeGreaterThan(0);
  });

  it('a feed skips such an event and keeps the others', () => {
    const skipped: Array<{ uid: string; reason: string }> = [];
    const out = splitFeed(cal(ve('a', 'FREQ=WEEKLY'), ve('bad', 'FREQ=DAILY;BYMONTHDAY=-1'), ve('b', 'FREQ=MONTHLY;BYMONTHDAY=-1')), skipped);
    expect(out.map((r) => r.uid).sort()).toEqual(['a', 'b']);
    expect(skipped.map((x) => x.uid)).toEqual(['bad']);
  });
});

describe('a series ical.js throws on while expanding', () => {
  afterEach(() => vi.restoreAllMocks());

  it('ends that series and leaves the other events of the range alone', () => {
    const good = stored(cal(ve('good', 'FREQ=DAILY')), 'good');
    const bad = { ...stored(cal(ve('bad', 'FREQ=WEEKLY')), 'bad'), etag: 'guard-bad' };
    // parsed (and cached) before the mock: reading the resource is fine, only its expansion throws
    expect(cachedResource(bad, 2028)).not.toBeNull();
    const original = Object.getOwnPropertyDescriptor(ICAL.RecurExpansion.prototype, 'next')?.value as (this: ICAL.RecurExpansion) => ICAL.Time;
    vi.spyOn(ICAL.RecurExpansion.prototype, 'next').mockImplementation(function (this: ICAL.RecurExpansion) {
      const self = this as unknown as { ruleIterators: Array<{ rule: ICAL.Recur }> };
      if (self.ruleIterators[0]?.rule.freq === 'WEEKLY') throw new Error('boom');
      return original.call(this);
    });
    const info = { truncated: false };
    const out = expand([good, bad], new Date('2027-06-01T00:00:00Z'), new Date('2027-06-08T00:00:00Z'), 2000, info);
    expect(out.map((o) => o.uid)).toEqual(Array(7).fill('good'));
    expect(info.truncated).toBe(true);
  });
});
