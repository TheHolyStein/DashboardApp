import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost, type MockRouter } from '@dash/module-kit/testing';
import type { ModuleInstance } from '@dash/contract';
import server from '../server/index.js';
import type { EntryAnswer, EntryList, Overview, Snapshot } from '../manifest.js';

const INSTANCES: ModuleInstance[] = [
  { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} },
  { id: 'i2', ownerId: 'u2', pageId: 'p2', settings: {} },
];
const U1 = { id: 'u1' };
const U2 = { id: 'u2' };
const SECRET = 'MY-PRIVATE-DIARY-TEXT';

async function setup(now = '2026-12-12T12:00:00Z'): Promise<{ host: MockHost; router: MockRouter }> {
  const host = await createMockHostWithSetup(server, {
    now: new Date(now),
    prepare: (h) => {
      h.setUsers([
        { id: 'u1', name: 'Dana', handle: 'dana', timeZone: 'Pacific/Auckland' },
        { id: 'u2', name: 'Eli', handle: 'eli', timeZone: 'UTC' },
      ]);
      h.setInstances(INSTANCES);
    },
  });
  return { host, router: createMockRouter(server, host) };
}

const put = (router: MockRouter, date: string, body: Record<string, unknown>, user = U1, level: 'edit' | 'view' = 'edit') =>
  router.call('PUT', `/entries/${date}`, { level, user, body });

describe('entries', () => {
  it('computes today in the user zone (Auckland is already 12-13)', async () => {
    const { router } = await setup();
    const a = (await router.call('GET', '/overview', { level: 'view', user: U1 })).body as Overview;
    const b = (await router.call('GET', '/overview', { level: 'view', user: U2 })).body as Overview;
    expect([a.date, b.date]).toEqual(['2026-12-13', '2026-12-12']);
    expect(a.chart).toHaveLength(30);
    expect(a.week).toHaveLength(7);
  });

  it('writes, updates and clears an entry; an all-empty save deletes it', async () => {
    const { router } = await setup();
    const res = await put(router, '2026-12-12', { mood: 4, energy: 2, gratitude: ['a', '', 'c'], text: 'Hello' });
    expect(res.status).toBe(200);
    expect((res.body as EntryAnswer).entry).toMatchObject({ mood: 4, energy: 2, gratitude: ['a', 'c'], text: 'Hello' });
    await put(router, '2026-12-12', { mood: 5, text: 'Changed' });
    const got = (await router.call('GET', '/entries/2026-12-12', { level: 'view', user: U1 })).body as EntryAnswer;
    expect(got.entry).toMatchObject({ mood: 5, energy: null, text: 'Changed' });
    expect(((await put(router, '2026-12-12', { text: '  ' })).body as EntryAnswer).entry).toBeNull();
  });

  it('validates the body and the date, forbids the future, and 403 at view', async () => {
    const { router } = await setup();
    expect((await put(router, '2026-12-12', { mood: 6 })).status).toBe(422);
    expect((await put(router, '2026-12-12', { gratitude: ['a', 'b', 'c', 'd'] })).status).toBe(422);
    expect((await put(router, '2026-12-12', { text: 'x'.repeat(10_001) })).status).toBe(422);
    expect((await put(router, '2026-02-30', { mood: 3 })).status).toBe(422);
    expect((await put(router, '2026-12-14', { mood: 3 })).status).toBe(422);
    expect((await put(router, '2026-12-12', { mood: 3 }, U1, 'view')).status).toBe(403);
    expect((await router.call('DELETE', '/entries/2026-12-12', { level: 'view', user: U1 })).status).toBe(403);
    expect((await router.call('GET', '/entries/nope', { level: 'view', user: U1 })).status).toBe(422);
  });

  it('delete answers 204', async () => {
    const { router } = await setup();
    await put(router, '2026-12-10', { mood: 3 });
    expect((await router.call('DELETE', '/entries/2026-12-10', { level: 'edit', user: U1 })).status).toBe(204);
    expect(((await router.call('GET', '/entries/2026-12-10', { level: 'view', user: U1 })).body as EntryAnswer).entry).toBeNull();
  });

  it('lists newest first and pages with a cursor', async () => {
    const { router } = await setup();
    for (const d of ['2026-12-08', '2026-12-09', '2026-12-10']) await put(router, d, { mood: 3, text: `day ${d}` });
    const first = (await router.call('GET', '/entries', { level: 'view', user: U1, query: { limit: '2' } })).body as EntryList;
    expect(first.items.map((i) => i.date)).toEqual(['2026-12-10', '2026-12-09']);
    expect(first.next).toBe('2026-12-09');
    const second = (await router.call('GET', '/entries', { level: 'view', user: U1, query: { limit: '2', before: first.next } })).body as EntryList;
    expect(second.items.map((i) => i.date)).toEqual(['2026-12-08']);
    expect(second.next).toBeNull();
  });

  it('streak: consecutive days, today open does not break it, a gap does', async () => {
    const { router } = await setup('2026-12-12T10:00:00Z'); // u2 (UTC): today 12-12
    for (const d of ['2026-12-09', '2026-12-10', '2026-12-11']) await put(router, d, { mood: 3 }, U2);
    await put(router, '2026-12-05', { mood: 3 }, U2);
    let o = (await router.call('GET', '/overview', { level: 'view', user: U2 })).body as Overview;
    expect([o.streak, o.best, o.today]).toEqual([3, 3, null]);
    await put(router, '2026-12-12', { mood: 3 }, U2);
    o = (await router.call('GET', '/overview', { level: 'view', user: U2 })).body as Overview;
    expect([o.streak, o.today?.mood]).toEqual([4, 3]);
    expect(o.week.at(-1)).toEqual({ date: '2026-12-12', mood: 3 });
  });

  it('the day rolls at the user midnight', async () => {
    const { host, router } = await setup('2026-12-12T10:00:00Z');
    await put(router, '2026-12-12', { mood: 3 }, U2);
    host.setNow(new Date('2026-12-13T00:30:00Z'));
    const o = (await router.call('GET', '/overview', { level: 'view', user: U2 })).body as Overview;
    expect([o.date, o.today, o.streak]).toEqual(['2026-12-13', null, 1]);
  });
});

describe('privacy between two users', () => {
  it('routes only ever return the caller own rows', async () => {
    const { router } = await setup();
    await put(router, '2026-12-10', { mood: 1, energy: 1, gratitude: [SECRET], text: SECRET }, U1);
    await put(router, '2026-12-10', { mood: 5, text: 'u2 text' }, U2);
    const asU2 = [
      await router.call('GET', '/entries/2026-12-10', { level: 'view', user: U2 }),
      await router.call('GET', '/entries', { level: 'view', user: U2 }),
      await router.call('GET', '/overview', { level: 'view', user: U2 }),
    ];
    for (const res of asU2) expect(JSON.stringify(res.body)).not.toContain(SECRET);
    expect(((asU2[0]!.body as EntryAnswer).entry)?.text).toBe('u2 text');
    // u2 deleting "their" 12-10 leaves u1's entry intact
    await router.call('DELETE', '/entries/2026-12-10', { level: 'edit', user: U2 });
    expect(((await router.call('GET', '/entries/2026-12-10', { level: 'view', user: U1 })).body as EntryAnswer).entry?.text).toBe(SECRET);
    // a user without any entries sees nothing of u1
    const empty = (await router.call('GET', '/entries', { level: 'view', user: { id: 'u3' } })).body as EntryList;
    expect(empty.items).toEqual([]);
  });

  it('snapshots carry no entry data and each goes to its owner instance with the owner date', async () => {
    const { host, router } = await setup();
    await put(router, '2026-12-12', { mood: 2, energy: 2, gratitude: [SECRET], text: SECRET }, U1);
    await server.onInstanceChange?.('updated', INSTANCES[0]!, host);
    const pushed = host.pushed;
    expect(pushed.map((p) => p.instanceId).sort()).toEqual(['i1', 'i2']);
    expect(JSON.stringify(pushed)).not.toContain(SECRET);
    const byId = new Map<string | null, Snapshot>(pushed.map((p) => [p.instanceId, p.data as Snapshot]));
    expect(byId.get('i1')?.date).toBe('2026-12-13');
    expect(byId.get('i2')?.date).toBe('2026-12-12');
    for (const p of pushed) expect(Object.keys(p.data as object).sort()).toEqual(['date', 'promptIndex']);
  });
});
