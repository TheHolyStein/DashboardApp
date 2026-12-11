import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ICAL from 'ical.js';
import { readResource, ResourceLimitError, splitFeed } from '../server/ical.js';
import { cachedResource, expand } from '../server/recurrence.js';
import { stored } from './helpers.js';

const ve = (uid: string, rule: string): string =>
  `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20270101T000000Z\r\nDTSTART:20270601T100000Z\r\nDTEND:20270601T110000Z\r\nSUMMARY:${uid}\r\nRRULE:${rule}\r\nEND:VEVENT\r\n`;
const cal = (...b: string[]): string => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//T//EN\r\n${b.join('')}END:VCALENDAR\r\n`;

// Each of these made unpatched ical.js 2 loop forever inside one next(): one such event froze the whole server.
// DTSTART of ve() is Tuesday 2027-06-01.
const HANGING = [
  'FREQ=DAILY;INTERVAL=7;BYDAY=WE',
  'FREQ=DAILY;INTERVAL=14;BYDAY=MO;UNTIL=20280101T000000Z',
  'FREQ=HOURLY;INTERVAL=168;BYDAY=WE',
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
// Never match: refused (ical.js gave wrong dates for the YEARLY one, Mar 1 and Mar 2).
const NEVER = [
  'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30',
  'FREQ=MONTHLY;BYMONTH=4,6;BYMONTHDAY=31,-31',
  // never repeats after DTSTART: no month has a sixth Monday
  'FREQ=MONTHLY;BYDAY=MO;BYSETPOS=6',
];
// Decades between instances, beyond what ical.js searches: later instances would be lost silently.
const SPARSE = ['FREQ=HOURLY;BYMONTH=2;BYMONTHDAY=29;BYDAY=MO', 'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=29;BYDAY=MO', 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;BYDAY=MO', 'FREQ=HOURLY;BYDAY=MO;BYMONTH=3;BYMONTHDAY=13'];
// Sparse but within what ical.js searches: accepted (no instance needs to fall in the test window).
const SPARSE_OK = ['FREQ=HOURLY;BYMONTH=1;BYMONTHDAY=26;BYDAY=TH,FR', 'FREQ=DAILY;BYMONTH=3;BYMONTHDAY=13;BYDAY=FR', 'FREQ=MONTHLY;BYMONTH=3;BYMONTHDAY=13;BYDAY=FR'];
const FINE = [
  // dense BYMONTH + BYMONTHDAY + BYDAY rules from holiday feeds (RFC 5545's US Election Day, Buß- und Bettag)
  'FREQ=YEARLY;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8',
  'FREQ=YEARLY;BYMONTH=11;BYDAY=WE;BYMONTHDAY=16,17,18,19,20,21,22',
  'FREQ=YEARLY;BYMONTH=6;BYDAY=SA;BYMONTHDAY=20,21,22,23,24,25,26',
  'FREQ=YEARLY;BYMONTH=5;BYDAY=SU;BYMONTHDAY=8,9,10,11,12,13,14',
  'FREQ=WEEKLY;BYDAY=TU;UNTIL=20280101T000000Z',
  'FREQ=YEARLY;BYDAY=FR;BYMONTHDAY=13',
  'FREQ=MONTHLY;BYMONTH=2;BYMONTHDAY=29',
  'FREQ=DAILY;INTERVAL=7;BYDAY=TU,WE',
  'FREQ=DAILY;INTERVAL=14',
  'FREQ=MONTHLY;BYMONTHDAY=-31',
  'FREQ=DAILY;BYMONTHDAY=1,15',
  'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=29',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE',
  'FREQ=MONTHLY;BYMONTHDAY=-1',
  'FREQ=MONTHLY;BYDAY=-1FR',
  'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
  'FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO',
  'FREQ=YEARLY;BYYEARDAY=1,-1',
];

describe('rules ical.js cannot expand are refused when read', () => {
  it.each([...HANGING, ...THROWING, ...NEVER, ...SPARSE])('refuses %s', (rule) => {
    expect(() => readResource(cal(ve('x', rule)))).toThrow(ResourceLimitError);
  });

  it.each(['BYHOUR=9', 'BYDAY=MO', 'BYMONTHDAY=3', 'INTERVAL=2'])('refuses an all-day HOURLY series (%s)', (extra) => {
    const allDay = `BEGIN:VEVENT\r\nUID:d\r\nDTSTAMP:20270101T000000Z\r\nDTSTART;VALUE=DATE:20270601\r\nDTEND;VALUE=DATE:20270602\r\nSUMMARY:d\r\nRRULE:FREQ=HOURLY;${extra}\r\nEND:VEVENT\r\n`;
    expect(() => readResource(cal(allDay))).toThrow(ResourceLimitError);
  });

  it('an out-of-range value is refused as well (ical.js already fails to parse it)', () => {
    expect(() => readResource(cal(ve('x', 'FREQ=DAILY;BYHOUR=25')))).toThrow(/BYHOUR/);
  });

  it.each(SPARSE_OK)('accepts %s', (rule) => {
    expect(() => readResource(cal(ve('x', rule)))).not.toThrow();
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

describe('the ical.js patch (patches/ical.js@2.2.1.patch)', () => {
  // Run in a worker: without the patch these loop forever, and a synchronous loop would hang the test run.
  it('ends rules whose filters never match instead of looping forever', async () => {
    const icalUrl = import.meta.resolve('ical.js');
    const code = `
      const { parentPort, workerData } = require('node:worker_threads');
      import(workerData.url).then(({ default: ICAL }) => {
        const out = [];
        for (const rule of workerData.rules) {
          const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:x', 'BEGIN:VEVENT', 'UID:s', 'DTSTAMP:20200101T000000Z', 'DTSTART:20270601T100000Z', 'RRULE:' + rule, 'END:VEVENT', 'END:VCALENDAR'].join('\\r\\n');
          const v = new ICAL.Component(ICAL.parse(ics)).getFirstSubcomponent('vevent');
          const it = new ICAL.RecurExpansion({ component: v, dtstart: v.getFirstPropertyValue('dtstart') });
          let n = 0;
          while (n < 10 && it.next()) n++;
          out.push(n);
        }
        parentPort.postMessage(out);
      });`;
    const rules = ['FREQ=DAILY;BYMONTHDAY=-1', 'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30', 'FREQ=WEEKLY;BYWEEKNO=2', 'FREQ=DAILY;INTERVAL=7;BYDAY=WE', 'FREQ=YEARLY;BYMONTH=11,6,7;BYDAY=2SA;BYSETPOS=7,5,-9'];
    const w = new Worker(code, { eval: true, workerData: { url: icalUrl, rules } });
    try {
      const got = await new Promise<number[]>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('ical.js still loops: is the patch applied (pnpm install)?')), 20_000);
        w.once('message', (m: number[]) => (clearTimeout(t), resolve(m)));
        w.once('error', (e: unknown) => (clearTimeout(t), reject(e instanceof Error ? e : new Error(String(e)))));
      });
      // only DTSTART itself (or nothing) comes back, and every call returned
      expect(got.every((n) => n <= 1)).toBe(true);
    } finally {
      await w.terminate();
    }
  }, 30_000);
});
