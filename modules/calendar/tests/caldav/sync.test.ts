import { describe, expect, it } from 'vitest';
import { as, base, create, personal, share } from '../api-helpers.js';
import { CHANGE_LOG_LIMIT, trimChanges } from '../../server/events-repo.js';
import { NS, bodyOf, davSetup, multistatus, type Dav } from './helpers.js';

const syncBody = (token: string): string =>
  `<?xml version="1.0"?><D:sync-collection xmlns:D="DAV:"><D:sync-token>${token}</D:sync-token><D:sync-level>1</D:sync-level><D:prop><D:getetag/></D:prop></D:sync-collection>`;

interface Synced {
  changed: string[];
  deleted: string[];
  token: string;
}

async function sync(dav: Dav, user: string, handle: string, cal: string, token: string): Promise<Synced> {
  const res = await dav.call(user, 'REPORT', `/dav/calendars/${handle}/${cal}/`, { headers: { depth: '0' }, body: syncBody(token) });
  const entries = multistatus(res);
  const uid = (href: string): string => decodeURIComponent(href.split('/').pop()!.replace(/\.ics$/, ''));
  return {
    changed: entries.filter((e) => e.status === null).map((e) => uid(e.href)).sort(),
    deleted: entries.filter((e) => e.status === 404).map((e) => uid(e.href)).sort(),
    token: /<D:sync-token>([^<]*)<\/D:sync-token>/.exec(bodyOf(res))![1]!.replace(/&amp;/g, '&'),
  };
}

describe('CalDAV sync-collection', () => {
  it('sync from token N returns exactly the changes after N including deletions', async () => {
    const dav = await davSetup();
    const { router } = dav;
    const cal = await personal(router, 'u1');
    const a = await create(router, 'u1', { calendarId: cal, title: 'A' });
    const b = await create(router, 'u1', { calendarId: cal, title: 'B' });

    const first = await sync(dav, 'u1', 'dani', cal, '');
    expect(first.changed).toEqual([a.uid, b.uid].sort());
    expect(first.deleted).toEqual([]);

    const none = await sync(dav, 'u1', 'dani', cal, first.token);
    expect(none).toEqual({ changed: [], deleted: [], token: first.token });

    const c = await create(router, 'u1', { calendarId: cal, title: 'C' });
    await router.call('PUT', `/events/${a.uid}`, { ...as('u1'), body: { ...base, calendarId: cal, etag: a.etag, title: 'A2' } });
    await router.call('DELETE', `/events/${b.uid}`, { ...as('u1'), query: { calendarId: cal, etag: b.etag } });

    const second = await sync(dav, 'u1', 'dani', cal, first.token);
    expect(second.changed).toEqual([a.uid, c.uid].sort());
    expect(second.deleted).toEqual([b.uid]);
    expect(second.token).not.toBe(first.token);
    // an event created and deleted after the token shows up as a deletion at most
    const d = await create(router, 'u1', { calendarId: cal, title: 'D' });
    const fresh = await sync(dav, 'u1', 'dani', cal, second.token);
    expect(fresh.changed).toEqual([d.uid]);
    // the token moves with the calendar's ctag
    const ctag = multistatus(await dav.call('u1', 'PROPFIND', `/dav/calendars/dani/${cal}/`, { headers: { depth: '0' }, body: '<D:propfind xmlns:D="DAV:"><D:prop><D:sync-token/></D:prop></D:propfind>' }));
    expect(ctag[0]!.props.get(`${NS.dav} sync-token`)?.node.text).toBe(fresh.token);
  });

  it('invalid token → valid-sync-token error', async () => {
    const dav = await davSetup();
    const cal = await personal(dav.router, 'u1');
    const other = await personal(dav.router, 'u2');
    const good = await sync(dav, 'u1', 'dani', cal, '');
    const seq = Number(good.token.split('/').pop());
    const otherToken = (await sync(dav, 'u2', 'eli', other, '')).token;
    for (const token of ['garbage', 'https://dashboard.invalid/x/sync/1', otherToken, `https://dashboard.invalid/${cal}/sync/${seq + 1}`]) {
      const res = await dav.call('u1', 'REPORT', `/dav/calendars/dani/${cal}/`, { headers: { depth: '0' }, body: syncBody(token) });
      expect([token, res.status, bodyOf(res).includes('valid-sync-token')]).toEqual([token, 403, true]);
    }
  });

  it('a token older than the trimmed change log is invalid', async () => {
    const dav = await davSetup();
    const { router, host } = dav;
    const cal = await personal(router, 'u1');
    for (let i = 0; i < 4; i++) await create(router, 'u1', { calendarId: cal, title: `E${i}` });
    const seq = host.store.db.get<{ sync_seq: number }>('SELECT sync_seq FROM m_calendar_calendars WHERE id = ?', [cal])!.sync_seq;
    expect(seq).toBe(4);
    const tokenAt = (n: number): string => `https://dashboard.invalid/${cal}/sync/${n}`;
    const status = async (n: number): Promise<number> =>
      (await dav.call('u1', 'REPORT', `/dav/calendars/dani/${cal}/`, { headers: { depth: '0' }, body: syncBody(tokenAt(n)) })).status;

    trimChanges(host.store.db, cal, seq, 2); // keeps seq 3 and 4
    expect(host.store.db.all('SELECT seq FROM m_calendar_changes WHERE calendar_id = ? ORDER BY seq', [cal])).toEqual([{ seq: 3 }, { seq: 4 }]);
    expect(await status(1)).toBe(403);
    expect(await status(2)).toBe(207);
    expect(await status(4)).toBe(207);
    expect(CHANGE_LOG_LIMIT).toBe(10_000);
  });

  it('writes keep at most 10 000 log rows per calendar', async () => {
    const { host, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const db = host.store.db;
    // Fill the log directly, then let one real write trim it.
    db.transaction(() => {
      for (let seq = 1; seq <= 10_005; seq++) {
        db.run("INSERT INTO m_calendar_changes (calendar_id, seq, uid, deleted, at) VALUES (?, ?, 'x', 0, '2027-01-01T00:00:00.000Z')", [cal, seq]);
      }
      db.run('UPDATE m_calendar_calendars SET sync_seq = 10005 WHERE id = ?', [cal]);
    });
    await create(router, 'u1', { calendarId: cal });
    const n = db.get<{ n: number; lo: number }>('SELECT COUNT(*) AS n, MIN(seq) AS lo FROM m_calendar_changes WHERE calendar_id = ?', [cal])!;
    expect(n).toEqual({ n: 10_000, lo: 7 });
  });

  it('an event that becomes private is reported as deleted to others; one that never was visible is not mentioned', async () => {
    const dav = await davSetup();
    const { router } = dav;
    const cal = await personal(router, 'u2');
    await share(router, 'u2', cal, [{ userId: 'u1', level: 'view' }]);
    const ev = await create(router, 'u2', { calendarId: cal, title: 'Visible' });
    const start = await sync(dav, 'u1', 'dani', cal, '');
    expect(start.changed).toEqual([ev.uid]);

    const hidden = await router.call('PUT', `/events/${ev.uid}`, { ...as('u2'), body: { ...base, calendarId: cal, etag: ev.etag, title: 'Now #private' } });
    expect(hidden.status).toBe(200);
    const secretFromStart = await create(router, 'u2', { calendarId: cal, title: 'Never #private' });

    const theirs = await sync(dav, 'u1', 'dani', cal, start.token);
    expect(theirs.deleted).toEqual([ev.uid]);
    expect(theirs.changed).toEqual([]);
    expect(JSON.stringify(theirs)).not.toContain(secretFromStart.uid);

    // the creator still sees both
    const mine = await sync(dav, 'u2', 'eli', cal, start.token);
    expect(mine.changed).toEqual([ev.uid, secretFromStart.uid].sort());

    // the creator's own private event that is deleted is reported to the creator
    const after = await sync(dav, 'u2', 'eli', cal, mine.token);
    const etag = multistatus(await dav.call('u2', 'PROPFIND', `/dav/calendars/eli/${cal}/${encodeURIComponent(secretFromStart.uid)}.ics`, { headers: { depth: '0' } }))[0]!.props.get(`${NS.dav} getetag`)!.node.text;
    await router.call('DELETE', `/events/${secretFromStart.uid}`, { ...as('u2'), query: { calendarId: cal, etag } });
    expect((await sync(dav, 'u2', 'eli', cal, after.token)).deleted).toEqual([secretFromStart.uid]);
    expect((await sync(dav, 'u1', 'dani', cal, after.token)).deleted).toEqual([]);
  });
});
