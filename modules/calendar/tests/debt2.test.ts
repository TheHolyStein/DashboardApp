import { describe, expect, it } from 'vitest';
import { expand, cachedResource } from '../server/recurrence.js';
import { splitFeed } from '../server/ical.js';
import { upsertEvent } from '../server/events-repo.js';
import { windowsToIana } from '../server/zones.js';
import { as, base, events, NOW, personal, setup } from './api-helpers.js';
import { stored } from './helpers.js';

const ve = (uid: string, extra = ''): string =>
  `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20270101T000000Z\r\nDTSTART:20270601T100000Z\r\nDTEND:20270601T110000Z\r\nSUMMARY:${uid}\r\n${extra}END:VEVENT\r\n`;
const feed = (...b: string[]): string => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//T//EN\r\n${b.join('')}END:VCALENDAR\r\n`;

describe('feed import skips resources over a limit (round 1, 1)', () => {
  it('splitFeed: 2 good + 1 MINUTELY -> 2 imported, 1 skipped; a malformed one still throws', () => {
    const skipped: Array<{ uid: string; reason: string }> = [];
    const out = splitFeed(feed(ve('a'), ve('bad', 'RRULE:FREQ=MINUTELY\r\n'), ve('b')), skipped);
    expect(out.map((o) => o.uid)).toEqual(['a', 'b']);
    expect(skipped).toEqual([{ uid: 'bad', reason: expect.stringMatching(/below hourly/) as string }]);
    expect(() => splitFeed(feed(ve('a'), 'BEGIN:VEVENT\r\nUID:x\r\nEND:VEVENT\r\n'))).toThrow();
  });

  it('a subscription with one odd event still imports the rest and warns', async () => {
    const { host, router } = await setup();
    host.respond('https://f.example/x.ics', { data: feed(ve('a'), ve('bad', 'RRULE:FREQ=SECONDLY\r\n'), ve('b')) });
    const res = await router.call('POST', '/subscriptions', { ...as('u1'), body: { name: 'F', url: 'https://f.example/x.ics', color: '#22aa44' } });
    expect(res.status).toBe(200);
    expect((await events(router, 'u1', '2027-05-01T00:00:00Z', '2027-07-01T00:00:00Z')).map((e) => e.title).sort()).toEqual(['a', 'b']);
  });

  it('local upsert stays strict', async () => {
    const { host, router } = await setup();
    const cal = await personal(router, 'u1');
    expect(() => upsertEvent(host.store.db, cal, feed(ve('bad', 'RRULE:FREQ=MINUTELY\r\n')), { creatorId: 'u1', now: NOW })).toThrow(/below hourly/);
  });
});

describe('Windows time zone names (round 1, 2)', () => {
  it('maps common names and nothing else', () => {
    expect(windowsToIana('W. Europe Standard Time')).toBe('Europe/Berlin');
    expect(windowsToIana('Pacific Standard Time')).toBe('America/Los_Angeles');
    expect(windowsToIana('Nowhere Standard Time')).toBeUndefined();
    expect(windowsToIana('constructor')).toBeUndefined();
  });

  const outlook = (withZone: boolean): string =>
    `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:Microsoft Exchange Server 2010\r\n` +
    (withZone
      ? 'BEGIN:VTIMEZONE\r\nTZID:W. Europe Standard Time\r\nBEGIN:STANDARD\r\nDTSTART:16010101T030000\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nRRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10\r\nEND:STANDARD\r\nBEGIN:DAYLIGHT\r\nDTSTART:16010101T020000\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\nRRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE\r\n'
      : '') +
    'BEGIN:VEVENT\r\nUID:outlook-1\r\nDTSTAMP:20270101T000000Z\r\nDTSTART;TZID=W. Europe Standard Time:20270105T090000\r\nDTEND;TZID=W. Europe Standard Time:20270105T100000\r\nRRULE:FREQ=WEEKLY\r\nSUMMARY:Outlook stand-up\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';

  for (const withZone of [true, false]) {
    it(`an Outlook event (VTIMEZONE ${withZone ? 'defined' : 'missing'}) reads as Europe/Berlin and can be edited (C3)`, async () => {
      const { host, router } = await setup();
      const cal = await personal(router, 'u1');
      const { uid, etag } = upsertEvent(host.store.db, cal, outlook(withZone), { creatorId: 'u1', now: NOW });
      const before = await events(router, 'u1');
      expect(before[0]).toMatchObject({ timeZone: 'Europe/Berlin', start: '2027-01-05T09:00:00', startUtc: '2027-01-05T08:00:00.000Z' });
      const res = await router.call('PUT', `/events/${uid}`, {
        ...as('u1'),
        body: { ...base, timeZone: before[0]!.timeZone, start: '2027-01-12T10:00:00', end: '2027-01-12T11:00:00', title: 'Moved', calendarId: cal, etag, scope: 'this', occurrenceStart: '2027-01-12T08:00:00Z' },
      });
      expect(res.status).toBe(200);
      const after = await events(router, 'u1');
      expect(after.map((e) => [e.title, e.start])).toEqual([
        ['Outlook stand-up', '2027-01-05T09:00:00'],
        ['Moved', '2027-01-12T10:00:00'],
        ['Outlook stand-up', '2027-01-19T09:00:00'],
        ['Outlook stand-up', '2027-01-26T09:00:00'],
      ]);
    });
  }
});

describe('stored resources (round 1, minors)', () => {
  it('an unreadable stored row is reported once per stored version, and left out', () => {
    const calls: string[] = [];
    const row = { ...stored(feed(ve('old', 'RRULE:FREQ=MINUTELY\r\n')), 'old'), etag: 'zz-warn' };
    const info = { truncated: false, onUnreadable: (r: { uid: string }) => calls.push(r.uid) };
    const from = new Date('2027-06-01T00:00:00Z');
    const to = new Date('2027-06-02T00:00:00Z');
    expect(expand([row], from, to, 2000, info)).toEqual([]);
    expect(expand([row], from, to, 2000, info)).toEqual([]);
    expect(calls).toEqual(['old']);
  });

  it('expanding does not mutate the cached parsed resource', () => {
    const row = {
      ...stored(feed('BEGIN:VEVENT\r\nUID:m\r\nDTSTAMP:20270101T000000Z\r\nDTSTART;TZID=Europe/Berlin:20270101T090000\r\nDTEND;TZID=Europe/Berlin:20270101T100000\r\nRRULE:FREQ=DAILY\r\nEND:VEVENT\r\n'), 'm'),
      etag: 'zz-mut',
    };
    const text = (): string => cachedResource(row, 2028)!.root.toString();
    const before = text();
    for (const [a, b] of [['2027-02-01', '2027-02-05'], ['2027-03-01', '2027-04-01']] as const) expand([row], new Date(`${a}T00:00:00Z`), new Date(`${b}T00:00:00Z`));
    expect(text()).toBe(before);
  });
});
