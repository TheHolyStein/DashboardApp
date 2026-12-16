import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost, type MockRouter } from '@dash/module-kit/testing';
import type { ModuleInstance } from '@dash/contract';
import server from '../server/index.js';
import type { Overview, Snapshot } from '../manifest.js';

const INSTANCES: ModuleInstance[] = [
  { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} },
  { id: 'i2', ownerId: 'u2', pageId: 'p2', settings: {} },
];

async function setup(now = '2026-12-12T10:00:00Z'): Promise<{ host: MockHost; router: MockRouter }> {
  const host = await createMockHostWithSetup(server, {
    now: new Date(now),
    prepare: (h) => {
      h.setUsers([
        { id: 'u1', name: 'Dana', handle: 'dana', timeZone: 'Europe/Berlin' },
        { id: 'u2', name: 'Eli', handle: 'eli', timeZone: 'UTC' },
      ]);
      h.setInstances(INSTANCES);
    },
  });
  return { host, router: createMockRouter(server, host) };
}
const add = (router: MockRouter, ml: number, id = 'u1') => router.call('POST', '/entries', { level: 'edit', user: { id }, body: { ml } });
const overview = async (router: MockRouter, id = 'u1') => (await router.call('GET', '/overview', { level: 'view', user: { id } })).body as Overview;
const lastFor = (host: MockHost, instanceId: string): Snapshot => host.pushed.filter((p) => p.instanceId === instanceId).at(-1)!.data as Snapshot;
const PUBLIC_KEYS = ['date', 'epoch', 'rev'];

describe('water routes', () => {
  it('has defaults and adds and undoes entries', async () => {
    const { router } = await setup();
    const o0 = await overview(router);
    expect(o0).toMatchObject({ goalMl: 2000, sizes: [150, 250, 500], totalMl: 0, streak: 0, canUndo: false, date: '2026-12-12' });
    expect(o0.prefs.reminders.enabled).toBe(false);
    const rev0 = (await overview(router)).rev;
    await add(router, 250);
    expect((await overview(router)).rev).toBeGreaterThan(rev0);
    const res = await add(router, 500);
    expect((res.body as Overview).totalMl).toBe(750);
    expect((res.body as Overview).entries.map((e) => e.ml)).toEqual([250, 500]);
    const undone = await router.call('DELETE', '/entries/last', { level: 'edit', user: { id: 'u1' } });
    expect((undone.body as Overview).totalMl).toBe(250);
    expect((await router.call('DELETE', '/entries/last', { level: 'edit', user: { id: 'u1' } })).status).toBe(200);
    expect((await overview(router)).totalMl).toBe(0);
    // nothing to undo is idempotent
    expect((await router.call('DELETE', '/entries/last', { level: 'edit', user: { id: 'u1' } })).status).toBe(200);
  });

  it('rejects bad bodies with 422 and view level with 403', async () => {
    const { router } = await setup();
    for (const ml of [0, -5, 3001, 1.5]) expect((await add(router, ml)).status).toBe(422);
    expect((await router.call('POST', '/entries', { level: 'view', body: { ml: 250 } })).status).toBe(403);
    expect((await router.call('DELETE', '/entries/last', { level: 'view' })).status).toBe(403);
    const prefs = { goalMl: 2000, sizes: [250], reminders: { enabled: true, wakeHour: 22, sleepHour: 8, everyMin: 90 } };
    expect((await router.call('PUT', '/prefs', { level: 'edit', body: prefs })).status).toBe(422);
    expect((await router.call('PUT', '/prefs', { level: 'edit', body: { ...prefs, sizes: [] } })).status).toBe(422);
    expect((await router.call('PUT', '/prefs', { level: 'edit', body: { ...prefs, sizes: [1, 2, 3, 4, 5, 6].map((n) => n * 100) } })).status).toBe(422);
    expect((await router.call('PUT', '/prefs', { level: 'view', body: prefs })).status).toBe(403);
  });

  it('keeps data private between users, in snapshots too', async () => {
    const { host, router } = await setup();
    await add(router, 400, 'u1');
    await add(router, 900, 'u2');
    expect((await overview(router, 'u1')).totalMl).toBe(400);
    expect((await overview(router, 'u2')).totalMl).toBe(900);
    // shared pages deliver snapshots to every viewer: only stamp and date, never amounts
    for (const p of host.pushed) expect(Object.keys(p.data as object).sort()).toEqual(PUBLIC_KEYS);
    expect(JSON.stringify(host.pushed)).not.toMatch(/400|900|goalMl|totalMl|prefs|entries|history/);
    await router.call('DELETE', '/entries/last', { level: 'edit', user: { id: 'u1' } });
    expect((await overview(router, 'u2')).totalMl).toBe(900);
    expect(lastFor(host, 'i1').rev).toBeGreaterThan(0);
  });

  it('saves prefs per user and changes goal, sizes', async () => {
    const { host, router } = await setup();
    const body = { goalMl: 2500, sizes: [200, 300], reminders: { enabled: true, wakeHour: 7, sleepHour: 23, everyMin: 60 } };
    const res = await router.call('PUT', '/prefs', { level: 'edit', user: { id: 'u1' }, body });
    expect((res.body as Overview).prefs).toEqual(body);
    expect(JSON.stringify(host.pushed)).not.toMatch(/2500|200|300/);
    expect((await overview(router, 'u2')).goalMl).toBe(2000);
  });

  it('counts the day in the owner zone and the streak of goal days', async () => {
    const { host, router } = await setup('2026-12-10T12:00:00Z');
    await add(router, 2000);
    host.setNow(new Date('2026-12-11T12:00:00Z'));
    await add(router, 2000);
    host.setNow(new Date('2026-12-12T12:00:00Z'));
    expect((await overview(router)).streak).toBe(2); // today still open
    await add(router, 2000);
    const o = await overview(router);
    expect(o.streak).toBe(3);
    expect(o.days.at(-1)).toEqual({ date: '2026-12-12', ml: 2000 });
    expect(o.days).toHaveLength(7);
    // 23:30 UTC is already the next day in Berlin, still today in UTC
    host.setNow(new Date('2026-12-12T23:30:00Z'));
    expect((await overview(router, 'u1')).date).toBe('2026-12-13');
    expect((await overview(router, 'u2')).date).toBe('2026-12-12');
    expect((await overview(router, 'u1')).totalMl).toBe(0);
  });

  it('reminds only behind pace inside waking hours, off by default, at most every N minutes', async () => {
    const { host, router } = await setup('2026-12-12T08:00:00Z'); // 09:00 Berlin
    const tick = (): Promise<void> => server.jobs!['tick']!({ host, instance: null, signal: new AbortController().signal });
    await tick();
    expect(host.notified).toHaveLength(0); // off by default
    const prefs = { goalMl: 2800, sizes: [250], reminders: { enabled: true, wakeHour: 8, sleepHour: 22, everyMin: 90 } };
    await router.call('PUT', '/prefs', { level: 'edit', user: { id: 'u1' }, body: prefs });
    await tick(); // 09:00: expected 200, not behind by a glass
    expect(host.notified).toHaveLength(0);
    host.setNow(new Date('2026-12-12T12:00:00Z')); // 13:00: expected 1000
    await tick();
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ userIds: ['u1'], titleKey: 'm.water.notify.title' });
    host.advance(30 * 60_000);
    await tick();
    expect(host.notified).toHaveLength(1); // within 90 min
    host.advance(61 * 60_000);
    await tick();
    expect(host.notified).toHaveLength(2);
    await add(router, 2800); // caught up
    host.advance(120 * 60_000);
    await tick();
    expect(host.notified).toHaveLength(2);
    host.setNow(new Date('2026-12-12T22:30:00Z')); // 23:30 Berlin, asleep
    await router.call('DELETE', '/entries/last', { level: 'edit', user: { id: 'u1' } });
    await tick();
    expect(host.notified).toHaveLength(2);
    expect(host.notified.every((n) => n.userIds?.[0] === 'u1')).toBe(true);
  });
});
