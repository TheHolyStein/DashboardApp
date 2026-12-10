import { describe, expect, it } from 'vitest';
import type { ModuleDb } from '@dash/contract';
import { upsertEvent } from '../../server/events-repo.js';
import { personal } from '../api-helpers.js';
import { bodyOf, davSetup, eventPath, multistatus, vevent, type Dav } from './helpers.js';

const NSDECL = 'xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"';
const queryBody = (range: { start?: string; end?: string }, shape: 'event' | 'prop' | 'calendar' = 'event'): string => {
  const attrs = Object.entries(range).map(([k, v]) => `${k}="${v}"`).join(' ');
  const tr = `<C:time-range ${attrs}/>`;
  const inner =
    shape === 'event'
      ? `<C:comp-filter name="VEVENT">${tr}</C:comp-filter>`
      : shape === 'prop'
        ? `<C:comp-filter name="VEVENT"><C:prop-filter name="SUMMARY">${tr}</C:prop-filter></C:comp-filter>`
        : tr;
  return `<?xml version="1.0"?><C:calendar-query ${NSDECL}><D:prop><D:getetag/></D:prop><C:filter><C:comp-filter name="VCALENDAR">${inner}</C:comp-filter></C:filter></C:calendar-query>`;
};

async function query(dav: Dav, cal: string, range: { start?: string; end?: string }, shape: 'event' | 'prop' | 'calendar' = 'event'): Promise<string[]> {
  const res = await dav.call('u1', 'REPORT', `/dav/calendars/dani/${cal}/`, { headers: { depth: '1' }, body: queryBody(range, shape) });
  return multistatus(res).map((r) => decodeURIComponent(r.href.split('/').pop()!.replace(/\.ics$/, ''))).sort();
}

/** A row written straight to the table (fast; the columns are what a real write would derive). */
function insertRow(db: ModuleDb, cal: string, uid: string, o: { ics: string; start: string; end: string; rrule?: boolean; until?: string | null; allDay?: boolean }): void {
  db.run(
    `INSERT INTO m_calendar_events (uid, calendar_id, recurrence_id, ics, etag, summary, dtstart_utc, dtend_utc, all_day, tzid, has_rrule, until_utc, creator_id, modified_at)
     VALUES (?, ?, '', ?, ?, 'x', ?, ?, ?, '', ?, ?, 'u1', '2027-01-01T00:00:00.000Z')`,
    [uid, cal, o.ics, `"${uid}"`, o.start, o.end, o.allDay ? 1 : 0, o.rrule ? 1 : 0, o.until === undefined ? o.end : o.until],
  );
}

const compact = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

describe('calendar-query time-range', () => {
  it('reads thousands of events (313 endless weekly with TZID) fast: start-only, end-only, up to 9999', async () => {
    const dav = await davSetup();
    const cal = await personal(dav.router, 'u1');
    const db = dav.host.store.db;
    const day = 86_400_000;
    const t0 = Date.UTC(2020, 0, 1, 10);
    db.transaction(() => {
      for (let i = 0; i < 4700; i++) {
        const start = t0 + i * 0.75 * day;
        insertRow(db, cal, `single-${i}`, { ics: vevent(`single-${i}`, 'S', compact(start), compact(start + 3_600_000)), start: new Date(start).toISOString(), end: new Date(start + 3_600_000).toISOString() });
      }
    });
    for (let i = 0; i < 313; i++) {
      const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//T//EN', 'BEGIN:VEVENT', `UID:weekly-${i}`, 'DTSTAMP:20200101T000000Z', 'DTSTART;TZID=Europe/Berlin:20200106T090000', 'DTEND;TZID=Europe/Berlin:20200106T100000', 'RRULE:FREQ=WEEKLY', 'SUMMARY:W', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
      upsertEvent(db, cal, ics, { creatorId: 'u1', now: dav.host.now() });
    }
    const singlesAfter = (ms: number): number => Array.from({ length: 4700 }, (_, i) => t0 + i * 0.75 * day + 3_600_000).filter((end) => end > ms).length;
    const singlesBefore = (ms: number): number => Array.from({ length: 4700 }, (_, i) => t0 + i * 0.75 * day).filter((s) => s < ms).length;

    const timed = async (range: { start?: string; end?: string }): Promise<{ n: number; ms: number }> => {
      const t = performance.now();
      const uids = await query(dav, cal, range);
      return { n: uids.length, ms: performance.now() - t };
    };
    const startOnly = await timed({ start: '20270101T000000Z' });
    expect(startOnly.n).toBe(313 + singlesAfter(Date.UTC(2027, 0, 1)));
    expect(startOnly.ms).toBeLessThan(3000);
    const endOnly = await timed({ end: '20200301T000000Z' });
    expect(endOnly.n).toBe(313 + singlesBefore(Date.UTC(2020, 2, 1)));
    expect(endOnly.ms).toBeLessThan(3000);
    const to9999 = await timed({ start: '20270101T000000Z', end: '99991231T235959Z' });
    expect(to9999.n).toBe(startOnly.n);
    expect(to9999.ms).toBeLessThan(3000);
    const finite = await timed({ start: '20270201T000000Z', end: '20270301T000000Z' });
    expect(finite.n).toBeGreaterThanOrEqual(313);
    expect(finite.ms).toBeLessThan(15_000);
  }, 60_000);

  it('returns cancelled events, unreadable rows, and events far beyond ten years', async () => {
    const dav = await davSetup();
    const cal = await personal(dav.router, 'u1');
    const db = dav.host.store.db;
    const cancelled = vevent('cancelled', 'Off', '20270105T090000Z', '20270105T100000Z', ['STATUS:CANCELLED']);
    expect((await dav.call('u1', 'PUT', eventPath('dani', cal, 'cancelled'), { body: cancelled })).status).toBe(201);
    insertRow(db, cal, 'broken', { ics: 'garbage', start: '2027-01-05T09:00:00.000Z', end: '2027-01-05T10:00:00.000Z' });
    insertRow(db, cal, 'broken-series', { ics: 'garbage', start: '2026-01-05T09:00:00.000Z', end: '2026-01-05T10:00:00.000Z', rrule: true, until: '2027-06-01T00:00:00.000Z' });
    const far = vevent('far', 'Far', '20400601T090000Z', '20400601T100000Z');
    expect((await dav.call('u1', 'PUT', eventPath('dani', cal, 'far'), { body: far })).status).toBe(201);

    const win = { start: '20270101T000000Z', end: '20270201T000000Z' };
    expect(await query(dav, cal, win)).toEqual(['broken', 'broken-series', 'cancelled']);
    expect(await query(dav, cal, { start: '20300101T000000Z' })).toEqual(['far']);
    expect(await query(dav, cal, { start: '20300101T000000Z', end: '99991231T000000Z' })).toEqual(['far']);
  });

  it('many series cannot crowd a UID out (an hourly endless series next to a single event)', async () => {
    const dav = await davSetup();
    const cal = await personal(dav.router, 'u1');
    const hourly = vevent('hourly', 'H', '20200101T000000Z', '20200101T003000Z', ['RRULE:FREQ=HOURLY']);
    expect((await dav.call('u1', 'PUT', eventPath('dani', cal, 'hourly'), { body: hourly })).status).toBe(201);
    expect((await dav.call('u1', 'PUT', eventPath('dani', cal, 'single'), { body: vevent('single', 'S', '20270110T090000Z', '20270110T100000Z') })).status).toBe(201);
    expect(await query(dav, cal, { start: '20270101T000000Z', end: '20270301T000000Z' })).toEqual(['hourly', 'single']);
  });

  it('uses only a time-range that is a direct child of the VEVENT comp-filter', async () => {
    const dav = await davSetup();
    const cal = await personal(dav.router, 'u1');
    await dav.call('u1', 'PUT', eventPath('dani', cal, 'a'), { body: vevent('a', 'A', '20270105T090000Z', '20270105T100000Z') });
    const none = { start: '20300101T000000Z', end: '20300102T000000Z' };
    expect(await query(dav, cal, none)).toEqual([]);
    expect(await query(dav, cal, none, 'prop')).toEqual(['a']); // nested elsewhere: ignored, everything returned
    expect(await query(dav, cal, none, 'calendar')).toEqual(['a']); // on VCALENDAR, not VEVENT: ignored
  });

  it('multiget answers repeated hrefs once and refuses more than 1000', async () => {
    const dav = await davSetup();
    const cal = await personal(dav.router, 'u1');
    await dav.call('u1', 'PUT', eventPath('dani', cal, 'a'), { body: vevent('a') });
    const body = (hrefs: string[]): string =>
      `<?xml version="1.0"?><C:calendar-multiget ${NSDECL}><D:prop><D:getetag/></D:prop>${hrefs.map((h) => `<D:href>${h}</D:href>`).join('')}</C:calendar-multiget>`;
    const path = eventPath('dani', cal, 'a');
    const res = multistatus(await dav.call('u1', 'REPORT', `/dav/calendars/dani/${cal}/`, { headers: { depth: '1' }, body: body([path, path, `http://x${path}`]) }));
    expect(res).toHaveLength(1);
    const many = await dav.call('u1', 'REPORT', `/dav/calendars/dani/${cal}/`, { headers: { depth: '1' }, body: body(Array.from({ length: 1001 }, (_, i) => `/dav/calendars/dani/${cal}/e${i}.ics`)) });
    expect(many.status).toBe(507);
    expect(bodyOf(many)).toContain('number-of-matches-within-limits');
  });
});
