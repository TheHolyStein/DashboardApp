import { describe, expect, it } from 'vitest';
import { as, base, create, events, personal } from '../api-helpers.js';
import { bodyOf, davSetup, eventPath, vevent } from './helpers.js';

describe('CalDAV preconditions', () => {
  it('PUT with stale If-Match → 412 and stored event unchanged', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const path = eventPath('dani', cal, 'c1');
    const first = await call('u1', 'PUT', path, { body: vevent('c1', 'One') });
    const second = await call('u1', 'PUT', path, { body: vevent('c1', 'Two'), headers: { 'if-match': first.headers!['ETag']! } });
    expect(second.status).toBe(204);
    const stale = await call('u1', 'PUT', path, { body: vevent('c1', 'Lost'), headers: { 'if-match': first.headers!['ETag']! } });
    expect(stale.status).toBe(412);
    expect(bodyOf(await call('u1', 'GET', path))).toContain('SUMMARY:Two');
    expect((await call('u1', 'PUT', path, { body: vevent('c1', 'X'), headers: { 'if-match': '"w"' } })).status).toBe(412);
  });

  it('web API edit then CalDAV PUT with old etag → 412', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const ev = await create(router, 'u1', { calendarId: cal, title: 'Web' });
    const edit = await router.call('PUT', `/events/${ev.uid}`, { ...as('u1'), body: { ...base, calendarId: cal, etag: ev.etag, title: 'Web 2' } });
    expect(edit.status).toBe(200);
    const res = await call('u1', 'PUT', eventPath('dani', cal, ev.uid), { body: vevent(ev.uid, 'Phone'), headers: { 'if-match': ev.etag } });
    expect(res.status).toBe(412);
    expect((await events(router, 'u1')).map((e) => e.title)).toEqual(['Web 2']);
  });

  it('CalDAV edit then web PUT with old etag → 409', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const ev = await create(router, 'u1', { calendarId: cal, title: 'Web' });
    const res = await call('u1', 'PUT', eventPath('dani', cal, ev.uid), { body: vevent(ev.uid, 'Phone'), headers: { 'if-match': ev.etag } });
    expect(res.status).toBe(204);
    const web = await router.call('PUT', `/events/${ev.uid}`, { ...as('u1'), body: { ...base, calendarId: cal, etag: ev.etag, title: 'Web 3' } });
    expect(web.status).toBe(409);
    expect((await events(router, 'u1')).map((e) => e.title)).toEqual(['Phone']);
  });

  it('If-None-Match:* on existing → 412; without any precondition an existing resource is not overwritten', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const path = eventPath('dani', cal, 'n1');
    expect((await call('u1', 'PUT', path, { body: vevent('n1', 'A') })).status).toBe(201);
    expect((await call('u1', 'PUT', path, { body: vevent('n1', 'B'), headers: { 'if-none-match': '*' } })).status).toBe(412);
    expect((await call('u1', 'PUT', path, { body: vevent('n1', 'C') })).status).toBe(412);
    expect(bodyOf(await call('u1', 'GET', path))).toContain('SUMMARY:A');
    // If-Match on a resource that does not exist
    expect((await call('u1', 'PUT', eventPath('dani', cal, 'nope'), { body: vevent('nope'), headers: { 'if-match': '"x"' } })).status).toBe(412);
  });

  it('two racing creates: exactly one wins', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const path = eventPath('dani', cal, 'r1');
    const res = await Promise.all([call('u1', 'PUT', path, { body: vevent('r1', 'A') }), call('u1', 'PUT', path, { body: vevent('r1', 'B') })]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 412]);
  });
});
