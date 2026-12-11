import { describe, expect, it, vi } from 'vitest';
import { createCalendar } from '../../server/calendars.js';
import { create, personal, share } from '../api-helpers.js';
import { bodyOf, davSetup, eventPath, vevent } from './helpers.js';

describe('CalDAV GET / PUT / DELETE', () => {
  it('GET returns identical bytes to what was PUT', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const body = vevent('abc-1@phone', 'Dentist ü & <b>', '20270105T090000Z', '20270105T100000Z', ['DESCRIPTION:line one\\nline two']);
    const put = await call('u1', 'PUT', eventPath('dani', cal, 'abc-1@phone'), { body, headers: { 'if-none-match': '*' } });
    expect(put.status).toBe(201);
    const etag = put.headers?.['ETag'];
    expect(etag).toMatch(/^"[0-9a-f]{16}"$/);
    const got = await call('u1', 'GET', eventPath('dani', cal, 'abc-1@phone'));
    expect(got.status).toBe(200);
    expect(got.headers?.['ETag']).toBe(etag);
    expect(got.headers?.['Content-Type']).toContain('text/calendar');
    expect(Buffer.from(bodyOf(got)).equals(Buffer.from(body))).toBe(true);
  });

  it('UIDs with @, /, spaces and braces round-trip through encoded paths', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const uid = '{A1/B 2}@example.com';
    expect((await call('u1', 'PUT', eventPath('dani', cal, uid), { body: vevent(uid) })).status).toBe(201);
    expect((await call('u1', 'GET', eventPath('dani', cal, uid))).status).toBe(200);
  });

  it('GET returns what the web API wrote', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const ev = await create(router, 'u1', { calendarId: cal, title: 'From web' });
    const got = await call('u1', 'GET', eventPath('dani', cal, ev.uid));
    expect(got.headers?.['ETag']).toBe(ev.etag);
    expect(bodyOf(got)).toContain('SUMMARY:From web');
  });

  it('UID mismatch with path → 403', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const res = await call('u1', 'PUT', eventPath('dani', cal, 'one'), { body: vevent('two') });
    expect(res.status).toBe(403);
    expect(bodyOf(res)).toContain('valid-calendar-object-resource');
    const two = vevent('a').replace('END:VEVENT', 'END:VEVENT\r\nBEGIN:VEVENT\r\nUID:b\r\nDTSTART:20270105T090000Z\r\nDTEND:20270105T100000Z\r\nEND:VEVENT');
    expect((await call('u1', 'PUT', eventPath('dani', cal, 'a'), { body: two })).status).toBe(403);
  });

  it('rejects data that is not one calendar object, and bodies over 256 KB', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    for (const body of ['hello', '', vevent('x').replace(/DTSTART[^\r]*\r\n/, '')]) {
      const res = await call('u1', 'PUT', eventPath('dani', cal, 'x'), { body });
      expect([body.slice(0, 10), res.status, bodyOf(res).includes('valid-calendar-data')]).toEqual([body.slice(0, 10), 403, true]);
    }
    const big = vevent('big', 'x', '20270105T090000Z', '20270105T100000Z', ['DESCRIPTION:' + 'a'.repeat(256 * 1024)]);
    const res = await call('u1', 'PUT', eventPath('dani', cal, 'big'), { body: big });
    expect([res.status, bodyOf(res).includes('valid-calendar-data')]).toEqual([403, true]);
  });

  it('PUT to read-only share → 403; to a view-level session → 403; to a subscription → 403; to a stranger → 404', async () => {
    const { call, router, host } = await davSetup();
    const cal = await personal(router, 'u2');
    await share(router, 'u2', cal, [{ userId: 'u1', level: 'view' }, { userId: 'u3', level: 'edit' }]);
    const put = (user: string, handle: string, calId: string, uid: string, level: 'view' | 'edit' = 'edit') =>
      call(user, 'PUT', eventPath(handle, calId, uid), { body: vevent(uid), level });
    expect((await put('u1', 'dani', cal, 'ro')).status).toBe(403);
    expect((await put('u3', 'fay', cal, 'rw', 'view')).status).toBe(403);
    expect((await put('u3', 'fay', cal, 'rw')).status).toBe(201);
    const sub = createCalendar(host.store.db, 'u1', { name: 'Feed', color: '#112233' }, { kind: 'subscription', sourceUrl: 'https://x.example/a.ics', now: host.now() });
    expect((await put('u1', 'dani', sub.id, 'sub')).status).toBe(403);
    const mine = await personal(router, 'u1');
    expect((await call('u3', 'PUT', eventPath('fay', mine, 'x'), { body: vevent('x') })).status).toBe(404);
  });

  it('event created from phone with "@dani !remind 30m" in the title produces the todo request and reminder', async () => {
    const { call, router, host } = await davSetup();
    const cal = await personal(router, 'u2');
    const res = await call('u2', 'PUT', eventPath('eli', cal, 'cmd-1'), { body: vevent('cmd-1', 'Dentist @dani !remind 30m') });
    expect(res.status).toBe(201);
    // The follow-up work runs after the response, so wait for it.
    const requests = (): Array<Record<string, unknown>> => host.published.filter((p) => p.name === 'todo.create.request').map((p) => p.payload as Record<string, unknown>);
    await vi.waitFor(() => expect(requests()).toEqual([expect.objectContaining({ title: 'Dentist @dani', assigneeId: 'u1', due: '2027-01-05T09:00:00.000Z' })]));
    await vi.waitFor(() => expect(host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_calendar_reminders')?.n).toBe(1));
    expect(host.published.filter((p) => p.name === 'calendar.event.changed').map((p) => p.payload)).toEqual([{ uid: 'cmd-1', calendarId: cal, kind: 'created' }]);
    // an edit that removes the command withdraws what was derived
    const etag = res.headers!['ETag']!;
    await call('u2', 'PUT', eventPath('eli', cal, 'cmd-1'), { body: vevent('cmd-1', 'Dentist'), headers: { 'if-match': etag } });
    await vi.waitFor(() => expect(host.published.filter((p) => p.name === 'todo.remove.request')).toHaveLength(1));
    expect(host.published.filter((p) => p.name === 'calendar.event.changed').at(-1)?.payload).toEqual({ uid: 'cmd-1', calendarId: cal, kind: 'updated' });
  });

  it('DELETE removes the event, publishes it, and honours If-Match', async () => {
    const { call, router, host } = await davSetup();
    const cal = await personal(router, 'u1');
    const ev = await create(router, 'u1', { calendarId: cal });
    const path = eventPath('dani', cal, ev.uid);
    expect((await call('u1', 'DELETE', path, { headers: { 'if-match': '"nope"' } })).status).toBe(412);
    expect((await call('u1', 'GET', path)).status).toBe(200);
    expect((await call('u1', 'DELETE', path, { headers: { 'if-match': ev.etag } })).status).toBe(204);
    expect((await call('u1', 'GET', path)).status).toBe(404);
    expect((await call('u1', 'DELETE', path)).status).toBe(404);
    expect(host.published.filter((p) => p.name === 'calendar.event.changed').at(-1)?.payload).toEqual({ uid: ev.uid, calendarId: cal, kind: 'deleted' });
    // read-only users may not delete
    const ev2 = await create(router, 'u1', { calendarId: cal });
    await share(router, 'u1', cal, [{ userId: 'u2', level: 'view' }]);
    expect((await call('u2', 'DELETE', eventPath('eli', cal, ev2.uid))).status).toBe(403);
  });

  it("another user's private event: GET/DELETE answer 404, PUT cannot overwrite it", async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u2');
    await share(router, 'u2', cal, [{ userId: 'u1', level: 'edit' }]);
    const secret = await create(router, 'u2', { calendarId: cal, title: 'Doctor #private' });
    const path = (h: string): string => eventPath(h, cal, secret.uid);
    const theirs = await call('u1', 'GET', path('dani'));
    expect([theirs.status, bodyOf(theirs).includes('Doctor')]).toEqual([404, false]);
    expect((await call('u1', 'DELETE', path('dani'))).status).toBe(404);
    for (const headers of [{}, { 'if-none-match': '*' }, { 'if-match': secret.etag }]) {
      const res = await call('u1', 'PUT', path('dani'), { body: vevent(secret.uid, 'Overwritten'), headers });
      expect([JSON.stringify(headers), res.status]).toEqual([JSON.stringify(headers), 412]);
    }
    expect(bodyOf(await call('u2', 'GET', path('eli')))).toContain('Doctor #private');
  });
});
