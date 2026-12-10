import { describe, expect, it } from 'vitest';
import { as, base, create, events, personal, setup } from './api-helpers.js';

describe('event conflicts', () => {
  it('PUT with stale etag → 409 and stored event unchanged', async () => {
    const { router } = await setup();
    const cal = await personal(router, 'u1');
    const ev = await create(router, 'u1', { calendarId: cal, title: 'Original' });
    const first = await router.call('PUT', `/events/${ev.uid}`, { ...as('u1'), body: { ...base, calendarId: cal, etag: ev.etag, title: 'Second' } });
    expect(first.status).toBe(200);
    const stale = await router.call('PUT', `/events/${ev.uid}`, { ...as('u1'), body: { ...base, calendarId: cal, etag: ev.etag, title: 'Lost' } });
    expect(stale.status).toBe(409);
    const err = (stale.body as { error: { code: string; details: { etag: string; event: { title: string } } } }).error;
    expect(err.code).toBe('conflict');
    expect(err.details.event.title).toBe('Second');
    expect(err.details.etag).toBe((first.body as { etag: string }).etag);
    expect((await events(router, 'u1')).map((e) => e.title)).toEqual(['Second']);
  });

  it('two concurrent PUTs with the same etag: exactly one succeeds', async () => {
    const { router } = await setup();
    const cal = await personal(router, 'u1');
    const ev = await create(router, 'u1', { calendarId: cal, title: 'Original' });
    const put = (title: string) =>
      router.call('PUT', `/events/${ev.uid}`, { ...as('u1'), body: { ...base, calendarId: cal, etag: ev.etag, title } });
    const results = await Promise.all([put('A'), put('B')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results[0].status === 200 ? 'A' : 'B';
    expect((await events(router, 'u1')).map((e) => e.title)).toEqual([winner]);
  });

  it('DELETE with stale etag → 409', async () => {
    const { router } = await setup();
    const cal = await personal(router, 'u1');
    const ev = await create(router, 'u1', { calendarId: cal });
    await router.call('PUT', `/events/${ev.uid}`, { ...as('u1'), body: { ...base, calendarId: cal, etag: ev.etag, title: 'Moved' } });
    const res = await router.call('DELETE', `/events/${ev.uid}`, { ...as('u1'), query: { calendarId: cal, etag: ev.etag } });
    expect(res.status).toBe(409);
    expect(await events(router, 'u1')).toHaveLength(1);
  });
});

describe('a stored row that a newer parse check refuses', () => {
  it('can still be deleted as a whole series; a one-instance delete is refused', async () => {
    const { router, host } = await setup();
    const cal = await personal(router, 'u1');
    const ev = await create(router, 'u1', { calendarId: cal, title: 'Legacy' });
    const row = host.store.db.get<{ ics: string }>('SELECT ics FROM m_calendar_events WHERE uid = ?', [ev.uid])!;
    // as stored before checkRule existed: a rule it now refuses
    host.store.db.run('UPDATE m_calendar_events SET ics = ? WHERE uid = ?', [row.ics.replace('SUMMARY:Legacy\r\n', 'SUMMARY:Legacy\r\nRRULE:FREQ=DAILY;BYMONTHDAY=-1\r\n'), ev.uid]);
    const one = await router.call('DELETE', `/events/${ev.uid}`, { ...as('u1'), query: { calendarId: cal, etag: ev.etag, scope: 'this', occurrenceStart: '2027-01-31T08:00:00Z' } });
    expect(one.status).toBe(422);
    const all = await router.call('DELETE', `/events/${ev.uid}`, { ...as('u1'), query: { calendarId: cal, etag: ev.etag, scope: 'all' } });
    expect(all.status).toBe(204);
    expect(host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_calendar_events WHERE uid = ?', [ev.uid])?.n).toBe(0);
  });
});
