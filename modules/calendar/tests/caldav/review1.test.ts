import { describe, expect, it } from 'vitest';
import { createCalendar } from '../../server/calendars.js';
import { handleDav } from '../../server/caldav/router.js';
import { el } from '../../server/caldav/xml.js';
import { importFeed } from '../../server/subscriptions.js';
import { davSetup, bodyOf, eventPath, vevent } from './helpers.js';

const syncBody = (token: string): string =>
  `<?xml version="1.0"?><D:sync-collection xmlns:D="DAV:"><D:sync-token>${token}</D:sync-token><D:prop><D:getetag/></D:prop></D:sync-collection>`;

describe('identical feed refresh', () => {
  it('leaves the ctag and an existing token untouched', async () => {
    const dav = await davSetup();
    const db = dav.host.store.db;
    const sub = createCalendar(db, 'u1', { name: 'Feed', color: '#112233' }, { kind: 'subscription', sourceUrl: 'https://x.example/a.ics', now: dav.host.now() });
    const feed = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//T//EN', ...[1, 2, 3].flatMap((i) => ['BEGIN:VEVENT', `UID:f${i}`, 'DTSTAMP:20270101T000000Z', `DTSTART:2027010${i}T090000Z`, `DTEND:2027010${i}T100000Z`, 'SUMMARY:F', 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n');
    const first = importFeed(db, sub, feed, dav.host.now());
    expect(first).toHaveLength(3);
    const seq = (): number => db.get<{ sync_seq: number }>('SELECT sync_seq FROM m_calendar_calendars WHERE id = ?', [sub.id])!.sync_seq;
    const before = seq();
    const rows = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_calendar_changes WHERE calendar_id = ?', [sub.id])!.n;
    for (let i = 0; i < 3; i++) expect(importFeed(db, sub, feed, dav.host.now())).toEqual([]);
    expect(seq()).toBe(before);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_calendar_changes WHERE calendar_id = ?', [sub.id])!.n).toBe(rows);
    const res = await dav.call('u1', 'REPORT', `/dav/calendars/dani/${sub.id}/`, { headers: { depth: '0' }, body: syncBody(`https://dashboard.invalid/${sub.id}/sync/${before}`) });
    expect(res.status).toBe(207);
    expect(bodyOf(res)).not.toContain('<D:response>');
  });
});

describe('PUT / DELETE do not wait for the follow-up work', () => {
  it('answers after the commit even if afterWrite never finishes', async () => {
    const dav = await davSetup();
    const cal = (await import('../api-helpers.js')).personal;
    const calId = await cal(dav.router, 'u1');
    let started = 0;
    const deps = { host: dav.host, afterWrite: () => { started++; return new Promise<void>(() => undefined); } };
    const call = (method: string, body?: string, headers: Record<string, string> = {}) =>
      handleDav({ method, path: eventPath('dani', calId, 'w1'), headers, rawBody: Buffer.from(body ?? ''), user: { id: 'u1', name: 'Dana', role: 'member' }, level: 'edit' }, deps);
    const timeout = new Promise<'hung'>((r) => setTimeout(() => r('hung'), 1500));
    const put = await Promise.race([call('PUT', vevent('w1')), timeout]);
    expect(put).not.toBe('hung');
    expect((put as { status: number }).status).toBe(201);
    const del = await Promise.race([call('DELETE'), timeout]);
    expect(del).not.toBe('hung');
    expect((del as { status: number }).status).toBe(204);
    expect(started).toBe(2);
  });

  it('a failing afterWrite does not fail the request', async () => {
    const dav = await davSetup();
    const calId = (await (await import('../api-helpers.js')).personal(dav.router, 'u1'));
    const deps = { host: dav.host, afterWrite: () => Promise.reject(new Error('boom')) };
    const res = await handleDav({ method: 'PUT', path: eventPath('dani', calId, 'w2'), headers: {}, rawBody: Buffer.from(vevent('w2')), user: { id: 'u1', name: 'Dana', role: 'member' }, level: 'edit' }, deps);
    expect(res.status).toBe(201);
  });
});

describe('xml el()', () => {
  it('writes an empty namespace as xmlns="" and does not look prefixes up on the prototype', () => {
    expect(el('', 'foo')).toBe('<foo xmlns=""/>');
    expect(el('toString', 'x')).toBe('<n0:x xmlns:n0="toString"/>');
    expect(el('constructor', 'x', 'y')).toBe('<n0:x xmlns:n0="constructor">y</n0:x>');
    expect(el('DAV:', 'href', 'a')).toBe('<D:href>a</D:href>');
  });
});

describe('PUT body checks', () => {
  it('rejects a body that is not valid UTF-8', async () => {
    const dav = await davSetup();
    const cal = await (await import('../api-helpers.js')).personal(dav.router, 'u1');
    const bytes = Buffer.concat([Buffer.from(vevent('u8', 'Caf')), Buffer.from([0xff, 0xfe])]);
    const res = await dav.call('u1', 'PUT', eventPath('dani', cal, 'u8'), { body: bytes });
    expect(res.status).toBe(403);
    expect(bodyOf(res)).toContain('valid-calendar-data');
  });

  it('rejects any component with another UID, e.g. a VTODO beside the VEVENT', async () => {
    const dav = await davSetup();
    const cal = await (await import('../api-helpers.js')).personal(dav.router, 'u1');
    const withTodo = vevent('t1').replace('END:VCALENDAR', 'BEGIN:VTODO\r\nUID:other\r\nDTSTAMP:20270101T000000Z\r\nSUMMARY:x\r\nEND:VTODO\r\nEND:VCALENDAR');
    const res = await dav.call('u1', 'PUT', eventPath('dani', cal, 't1'), { body: withTodo });
    expect(res.status).toBe(403);
    expect(bodyOf(res)).toContain('valid-calendar-object-resource');
    const same = vevent('t1').replace('END:VCALENDAR', 'BEGIN:VTODO\r\nUID:t1\r\nDTSTAMP:20270101T000000Z\r\nSUMMARY:x\r\nEND:VTODO\r\nEND:VCALENDAR');
    expect((await dav.call('u1', 'PUT', eventPath('dani', cal, 't1'), { body: same })).status).toBe(201);
  });
});
