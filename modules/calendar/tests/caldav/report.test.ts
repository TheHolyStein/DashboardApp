import { describe, expect, it } from 'vitest';
import { as, base, create, personal, share } from '../api-helpers.js';
import { NS, bodyOf, davSetup, multistatus, propfindBody } from './helpers.js';

const HEAD = '<?xml version="1.0"?>';
const NSDECL = 'xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"';

const multigetBody = (...hrefs: string[]): string =>
  `${HEAD}<C:calendar-multiget ${NSDECL}><D:prop><D:getetag/><C:calendar-data/></D:prop>${hrefs.map((h) => `<D:href>${h}</D:href>`).join('')}</C:calendar-multiget>`;

const queryBody = (range?: { start?: string; end?: string }): string => {
  const attrs = range ? Object.entries(range).map(([k, v]) => `${k}="${v}"`).join(' ') : '';
  const inner = range ? `<C:comp-filter name="VEVENT"><C:time-range ${attrs}/></C:comp-filter>` : '<C:comp-filter name="VEVENT"/>';
  return `${HEAD}<C:calendar-query ${NSDECL}><D:prop><D:getetag/></D:prop><C:filter><C:comp-filter name="VCALENDAR">${inner}</C:comp-filter></C:filter></C:calendar-query>`;
};

const REPORT = { headers: { depth: '1' } };

describe('CalDAV REPORT', () => {
  it('multiget returns requested resources with etags', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const a = await create(router, 'u1', { calendarId: cal, title: 'Alpha' });
    const b = await create(router, 'u1', { calendarId: cal, title: 'Beta' });
    const home = `/dav/calendars/dani/${cal}/`;
    const res = multistatus(
      await call('u1', 'REPORT', home, {
        ...REPORT,
        body: multigetBody(
          `${home}${encodeURIComponent(a.uid)}.ics`, // percent-encoded (the "@" of the uid)
          `http://dash.example:8080${home}${b.uid}.ics`, // absolute URL, not encoded
          `${home}missing.ics`,
        ),
      }),
    );
    expect(res).toHaveLength(3);
    expect(res[0]!.props.get(`${NS.dav} getetag`)?.node.text).toBe(a.etag);
    expect(res[0]!.props.get(`${NS.caldav} calendar-data`)?.node.text).toContain('SUMMARY:Alpha');
    expect(res[0]!.href).toBe(`${home}${encodeURIComponent(a.uid)}.ics`);
    expect(res[1]!.props.get(`${NS.dav} getetag`)?.node.text).toBe(b.etag);
    expect(res[2]!.status).toBe(404);
  });

  it('multiget does not reach into other calendars', async () => {
    const { call, router } = await davSetup();
    const mine = await personal(router, 'u1');
    const theirs = await personal(router, 'u2');
    const ev = await create(router, 'u2', { calendarId: theirs });
    const res = multistatus(
      await call('u1', 'REPORT', `/dav/calendars/dani/${mine}/`, { ...REPORT, body: multigetBody(`/dav/calendars/dani/${theirs}/${encodeURIComponent(ev.uid)}.ics`) }),
    );
    expect(res.map((r) => r.status)).toEqual([404]);
  });

  it('time-range returns a weekly event whose 5th occurrence is in range', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    // Tuesdays 09:00 Berlin from 2027-01-05: 5, 12, 19, 26 January, 2 February
    const weekly = await create(router, 'u1', { calendarId: cal, title: 'Weekly', rrule: 'FREQ=WEEKLY' });
    const single = await create(router, 'u1', { calendarId: cal, title: 'Single' }); // 2027-01-05 only
    const query = async (range?: { start?: string; end?: string }): Promise<string[]> =>
      multistatus(await call('u1', 'REPORT', `/dav/calendars/dani/${cal}/`, { ...REPORT, body: queryBody(range) }))
        .map((r) => decodeURIComponent(r.href.split('/').pop()!.replace(/\.ics$/, '')))
        .sort();
    const both = [weekly.uid, single.uid].sort();
    expect(await query({ start: '20270202T000000Z', end: '20270203T000000Z' })).toEqual([weekly.uid]);
    expect(await query({ start: '20270105T000000Z', end: '20270106T000000Z' })).toEqual(both);
    expect(await query({ start: '20270127T000000Z', end: '20270201T000000Z' })).toEqual([]); // between the 4th and the 5th
    expect(await query({ start: '20261201T000000Z', end: '20261231T000000Z' })).toEqual([]); // before the series
    expect(await query({ start: '20300101T000000Z' })).toEqual([weekly.uid]); // open end, far later
    expect(await query({ start: '20250101T000000Z', end: '20290101T000000Z' })).toEqual(both); // longer than one expansion window
    expect(await query()).toEqual(both); // no time-range: everything
  });

  it('time-range covers an override moved into the window', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const weekly = await create(router, 'u1', { calendarId: cal, title: 'Weekly', rrule: 'FREQ=WEEKLY;COUNT=2' });
    const moved = await router.call('PUT', `/events/${weekly.uid}`, {
      ...as('u1'),
      body: { ...base, calendarId: cal, etag: weekly.etag, title: 'Weekly', rrule: 'FREQ=WEEKLY;COUNT=2', scope: 'this', occurrenceStart: '2027-01-12T08:00:00Z', start: '2027-03-10T09:00:00', end: '2027-03-10T10:00:00' },
    });
    expect(moved.status).toBe(200);
    const res = multistatus(await call('u1', 'REPORT', `/dav/calendars/dani/${cal}/`, { ...REPORT, body: queryBody({ start: '20270310T000000Z', end: '20270311T000000Z' }) }));
    expect(res).toHaveLength(1);
  });

  it('other user\'s private event absent from every report', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u2');
    await share(router, 'u2', cal, [{ userId: 'u1', level: 'edit' }]);
    const open = await create(router, 'u2', { calendarId: cal, title: 'Open' });
    const secret = await create(router, 'u2', { calendarId: cal, title: 'Doctor #private' });
    const home = `/dav/calendars/dani/${cal}/`;

    const listing = async (user: string, handle: string): Promise<string[]> => {
      const h = `/dav/calendars/${handle}/${cal}/`;
      const propfind = multistatus(await call(user, 'PROPFIND', h, { headers: { depth: '1' }, body: propfindBody('D:getetag') })).map((r) => r.href);
      const query = multistatus(await call(user, 'REPORT', h, { ...REPORT, body: queryBody({ start: '20270101T000000Z', end: '20270201T000000Z' }) })).map((r) => r.href);
      const sync = multistatus(
        await call(user, 'REPORT', h, { ...REPORT, body: `${HEAD}<D:sync-collection ${NSDECL}><D:sync-token/><D:prop><D:getetag/></D:prop></D:sync-collection>` }),
      ).map((r) => r.href);
      const get = multistatus(await call(user, 'REPORT', h, { ...REPORT, body: multigetBody(`${h}${encodeURIComponent(secret.uid)}.ics`) })).map((r) => r.status);
      expect(propfind.slice(1)).toEqual(query); // same resources everywhere
      expect(sync).toEqual(query);
      expect(get).toEqual(query.includes(`${h}${encodeURIComponent(secret.uid)}.ics`) ? [null] : [404]);
      return query;
    };
    expect(await listing('u1', 'dani')).toEqual([`${home}${encodeURIComponent(open.uid)}.ics`]);
    expect(await listing('u2', 'eli')).toHaveLength(2);
    const hidden = await call('u1', 'GET', `${home}${encodeURIComponent(secret.uid)}.ics`);
    expect([hidden.status, bodyOf(hidden).includes('Doctor')]).toEqual([404, false]);
    expect((await call('u2', 'GET', `/dav/calendars/eli/${cal}/${encodeURIComponent(secret.uid)}.ics`)).status).toBe(200);
  });

  it('answers 403 supported-report for reports it does not know, and 404 for a stranger', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u2');
    const mine = await personal(router, 'u1');
    const odd = `${HEAD}<D:version-tree xmlns:D="DAV:"/>`;
    const res = await call('u1', 'REPORT', `/dav/calendars/dani/${mine}/`, { ...REPORT, body: odd });
    expect([res.status, bodyOf(res).includes('supported-report')]).toEqual([403, true]);
    expect((await call('u1', 'REPORT', `/dav/calendars/dani/${cal}/`, { ...REPORT, body: queryBody() })).status).toBe(404);
  });
});
