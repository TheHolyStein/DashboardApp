import { describe, expect, it } from 'vitest';
import { as, personal, share } from '../api-helpers.js';
import { NS, bodyOf, davSetup, fixtureXml, hrefOf, multistatus, propfindBody } from './helpers.js';

const CLIENTS = ['ios', 'davx5', 'thunderbird'] as const;

describe('CalDAV discovery', () => {
  it.each(CLIENTS)('%s discovery sequence yields principal → home → calendar list', async (client) => {
    const { call } = await davSetup();
    const root = multistatus(await call('u1', 'PROPFIND', '/dav/', { headers: { depth: '0' }, body: fixtureXml(`${client}-1-root`) }));
    const principal = hrefOf(root[0]?.props.get(`${NS.dav} current-user-principal`)?.node);
    expect(principal).toBe('/dav/principals/dani/');

    const pr = multistatus(await call('u1', 'PROPFIND', principal!, { headers: { depth: '0' }, body: fixtureXml(`${client}-2-principal`) }));
    const home = hrefOf(pr[0]?.props.get(`${NS.caldav} calendar-home-set`)?.node);
    expect(home).toBe('/dav/calendars/dani/');

    const list = multistatus(await call('u1', 'PROPFIND', home!, { headers: { depth: '1' }, body: fixtureXml(`${client}-3-home`) }));
    expect(list).toHaveLength(2); // the home and Personal
    const cal = list[1]!;
    expect(cal.href).toMatch(/^\/dav\/calendars\/dani\/[0-9a-f-]+\/$/);
    expect(cal.props.get(`${NS.dav} displayname`)?.node.text).toBe('Personal');
    expect(cal.props.get(`${NS.dav} resourcetype`)?.node.children.map((c) => c.name).sort()).toEqual(['calendar', 'collection']);
    expect(cal.props.get(`${NS.dav} current-user-privilege-set`)?.status).toBe(200);
  });

  it('answers calendar properties from the calendar row', async () => {
    const { call, router, host } = await davSetup();
    const cal = await personal(router, 'u1');
    const body = propfindBody('A:calendar-color', 'C:supported-calendar-component-set', 'CS:getctag', 'D:sync-token', 'D:getcontenttype').replace(
      '</D:prop>',
      '<X:nonsense xmlns:X="urn:x"/></D:prop>',
    );
    const res = multistatus(await call('u1', 'PROPFIND', `/dav/calendars/dani/${cal}/`, { headers: { depth: '0' }, body }))[0]!;
    expect(res.props.get(`${NS.apple} calendar-color`)?.node.text).toBe('#3B82F6FF');
    expect(res.props.get(`${NS.caldav} supported-calendar-component-set`)?.node.children[0]?.attrs['name']).toBe('VEVENT');
    const seq = host.store.db.get<{ sync_seq: number }>('SELECT sync_seq FROM m_calendar_calendars WHERE id = ?', [cal])!.sync_seq;
    expect(res.props.get(`${NS.cs} getctag`)?.node.text).toBe(res.props.get(`${NS.dav} sync-token`)?.node.text);
    expect(res.props.get(`${NS.cs} getctag`)?.node.text).toMatch(new RegExp(`/sync/${seq}$`));
    expect(res.props.get(`${NS.dav} getcontenttype`)?.status).toBe(404); // a collection has none
    expect(res.props.get('urn:x nonsense')?.status).toBe(404);
  });

  it('OPTIONS announces calendar-access; the well-known URL redirects for every method', async () => {
    const { call } = await davSetup();
    const opt = await call('u1', 'OPTIONS', '/dav/');
    expect(opt.status).toBe(200);
    expect(opt.headers?.['DAV']).toBe('1, 3, calendar-access');
    expect(opt.headers?.['Allow']).toContain('PROPFIND');
    for (const m of ['GET', 'PROPFIND', 'OPTIONS']) {
      const r = await call('u1', m, '/.well-known/caldav');
      expect([r.status, r.headers?.['Location']]).toEqual([301, '/dav/']);
    }
  });

  it('Depth infinity → 403', async () => {
    const { call } = await davSetup();
    const res = await call('u1', 'PROPFIND', '/dav/calendars/dani/', { headers: { depth: 'infinity' }, body: propfindBody('D:resourcetype') });
    expect(res.status).toBe(403);
    expect(bodyOf(res)).toContain('propfind-finite-depth');
  });

  it('read-only share reports no write privilege', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u2');
    await share(router, 'u2', cal, [{ userId: 'u1', level: 'view' }, { userId: 'u3', level: 'edit' }]);
    const privileges = async (user: string, handle: string, level: 'view' | 'edit' = 'edit'): Promise<string[]> => {
      const r = multistatus(await call(user, 'PROPFIND', `/dav/calendars/${handle}/${cal}/`, { level, headers: { depth: '0' }, body: propfindBody('D:current-user-privilege-set') }));
      return r[0]!.props.get(`${NS.dav} current-user-privilege-set`)!.node.children.map((p) => p.children[0]!.name);
    };
    expect(await privileges('u1', 'dani')).toEqual(['read', 'read-current-user-privilege-set']);
    expect(await privileges('u3', 'fay')).toContain('write');
    expect(await privileges('u2', 'eli')).toContain('write');
    // the module level caps it: an edit share does not help a view-level user
    expect(await privileges('u3', 'fay', 'view')).not.toContain('write');
  });

  it("shared calendars appear in the permitted user's home, with the owner's principal", async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u2');
    await share(router, 'u2', cal, [{ userId: 'u1', level: 'view' }]);
    const list = multistatus(await call('u1', 'PROPFIND', '/dav/calendars/dani/', { headers: { depth: '1' }, body: propfindBody('D:owner') }));
    const shared = list.find((r) => r.href === `/dav/calendars/dani/${cal}/`);
    expect(hrefOf(shared?.props.get(`${NS.dav} owner`)?.node)).toBe('/dav/principals/eli/');
  });

  it("stranger's calendar path → 404 (not 403, no existence leak)", async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u2');
    const body = propfindBody('D:resourcetype');
    for (const path of [`/dav/calendars/dani/${cal}/`, `/dav/calendars/eli/${cal}/`, '/dav/calendars/eli/', '/dav/principals/eli/', `/dav/calendars/dani/${cal}/x.ics`, '/dav/calendars/dani/no-such/']) {
      const res = await call('u1', 'PROPFIND', path, { headers: { depth: '0' }, body });
      expect([path, res.status]).toEqual([path, 404]);
    }
    const stranger = await call('u1', 'PROPFIND', `/dav/calendars/dani/${cal}/`, { headers: { depth: '0' }, body });
    const absent = await call('u1', 'PROPFIND', '/dav/calendars/dani/00000000-0000-0000-0000-000000000000/', { headers: { depth: '0' }, body });
    expect([stranger.status, bodyOf(stranger)]).toEqual([absent.status, bodyOf(absent)]);
  });

  it('entity-bomb body rejected', async () => {
    const { call } = await davSetup();
    const bomb = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">]><D:propfind xmlns:D="DAV:"><D:prop><D:displayname>&lol2;</D:displayname></D:prop></D:propfind>`;
    expect((await call('u1', 'PROPFIND', '/dav/', { headers: { depth: '0' }, body: bomb })).status).toBe(400);
    const big = await call('u1', 'PROPFIND', '/dav/', { headers: { depth: '0' }, body: Buffer.alloc(1_000_001, 0x20) });
    expect(big.status).toBe(413);
    expect((await call('u1', 'PROPFIND', '/dav/', { headers: { depth: '0' }, body: '<D:propfind' })).status).toBe(400);
  });

  it('missing/invalid Basic → 401 with WWW-Authenticate', async () => {
    const { call } = await davSetup();
    const res = await call(null, 'PROPFIND', '/dav/', { headers: { depth: '0' } });
    expect(res.status).toBe(401);
    expect(res.headers?.['WWW-Authenticate']).toMatch(/^Basic realm=/);
  });

  it('an empty PROPFIND body means allprop; propname lists names only', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const all = multistatus(await call('u1', 'PROPFIND', `/dav/calendars/dani/${cal}/`, { headers: { depth: '0' } }))[0]!;
    expect(all.props.get(`${NS.dav} displayname`)?.node.text).toBe('Personal');
    const names = multistatus(
      await call('u1', 'PROPFIND', `/dav/calendars/dani/${cal}/`, { headers: { depth: '0' }, body: '<D:propfind xmlns:D="DAV:"><D:propname/></D:propfind>' }),
    )[0]!;
    expect(names.props.get(`${NS.dav} displayname`)?.node.text).toBe('');
  });

  it('escapes everything it writes', async () => {
    const { call, router } = await davSetup();
    const cal = await personal(router, 'u1');
    const res = await router.call('PATCH', `/calendars/${cal}`, { ...as('u1'), body: { name: 'A & <B> "C"' } });
    expect(res.status).toBe(200);
    const out = multistatus(await call('u1', 'PROPFIND', `/dav/calendars/dani/${cal}/`, { headers: { depth: '0' }, body: propfindBody('D:displayname') }));
    expect(out[0]!.props.get(`${NS.dav} displayname`)?.node.text).toBe('A & <B> "C"');
  });
});
