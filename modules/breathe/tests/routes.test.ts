import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import { settings } from '../manifest.js';
import server from '../server/index.js';

const T0 = new Date('2026-03-04T10:00:00Z'); // Wednesday

async function setup(now = T0) {
  const host = await createMockHostWithSetup(server, { now });
  host.setUsers([
    { id: 'u1', name: 'A', handle: 'a', role: 'member', timeZone: 'UTC' },
    { id: 'u2', name: 'B', handle: 'b', role: 'member', timeZone: 'Europe/Berlin' },
  ]);
  host.setInstances([
    { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} },
    { id: 'i2', ownerId: 'u2', pageId: 'p2', settings: {} },
  ]);
  return { host, router: createMockRouter(server, host) };
}
const post = (router: Awaited<ReturnType<typeof setup>>['router'], user: string, over: object = {}) =>
  router.call('POST', '/sessions', { level: 'view', user: { id: user, name: user, role: 'member' }, body: { pattern: 'box', seconds: 180, ...over } });

describe('sessions', () => {
  it('logs a session, answers stats and pushes only to the owner', async () => {
    const { host, router } = await setup();
    const res = await post(router, 'u1');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ streak: 1, minutesWeek: 3, sessionsToday: 1 });
    expect(host.pushed.map((p) => p.instanceId)).toEqual(['i1']);
    expect(host.pushed[0]?.data).toEqual({ suggest: false, version: 1, day: '2026-03-04' }); // nothing private in the snapshot
  });

  it('caps sessions per user and day with a 429, other users and days unaffected', async () => {
    const { host, router } = await setup();
    for (let i = 0; i < 50; i++) expect((await post(router, 'u1', { seconds: 30 })).status).toBe(200);
    expect((await post(router, 'u1')).status).toBe(429);
    expect((await post(router, 'u2')).status).toBe(200);
    host.advance(86_400_000);
    expect((await post(router, 'u1')).status).toBe(200);
  });

  it('streak is exact for any history length (400 consecutive days)', async () => {
    const { host, router } = await setup();
    for (let i = 0; i < 400; i++) {
      const day = new Date(T0.getTime() - i * 86_400_000).toISOString().slice(0, 10);
      host.store.db.run('INSERT INTO m_breathe_sessions (id, user_id, started_at, seconds, pattern, day) VALUES (?, ?, ?, 60, ?, ?)', [`h${i}`, 'u1', `${day}T08:00:00.000Z`, 'box', day]);
    }
    const res = await router.call('GET', '/stats', { level: 'view', user: { id: 'u1', name: 'A', role: 'member' } });
    expect((res.body as { streak: number }).streak).toBe(400);
  });

  it('GET /stats is the caller only', async () => {
    const { router } = await setup();
    await post(router, 'u1');
    const other = await router.call('GET', '/stats', { level: 'view', user: { id: 'u2', name: 'B', role: 'member' } });
    expect(other.body).toEqual({ streak: 0, minutesWeek: 0, sessionsToday: 0 });
  });

  it('rejects bad bodies with 422', async () => {
    const { router } = await setup();
    expect((await post(router, 'u1', { seconds: 5 })).status).toBe(422);
    expect((await post(router, 'u1', { pattern: 'x' })).status).toBe(422);
  });

  it('history is private to each user', async () => {
    const { router } = await setup();
    await post(router, 'u1');
    const mine = await router.call('GET', '/history', { level: 'view', user: { id: 'u1', name: 'A', role: 'member' } });
    const theirs = await router.call('GET', '/history', { level: 'view', user: { id: 'u2', name: 'B', role: 'member' } });
    expect((mine.body as { sessions: unknown[] }).sessions).toHaveLength(1);
    expect(theirs.body).toEqual({ stats: { streak: 0, minutesWeek: 0, sessionsToday: 0 }, sessions: [] });
  });

  it('streak runs over days and minutes reset on a new week', async () => {
    const { host, router } = await setup();
    await post(router, 'u1', { seconds: 60 });
    host.advance(86_400_000); // Thursday
    await post(router, 'u1', { seconds: 120 });
    host.advance(86_400_000 * 4); // Monday of next week; the streak broke on Sunday
    const res = await router.call('GET', '/history', { level: 'view', user: { id: 'u1', name: 'A', role: 'member' } });
    expect((res.body as { stats: unknown }).stats).toEqual({ streak: 0, minutesWeek: 0, sessionsToday: 0 });
  });

  it('keeps the streak alive until the end of the next day and counts days in the user zone', async () => {
    const { host, router } = await setup(new Date('2026-03-04T23:30:00Z')); // 00:30 Thursday in Berlin
    await post(router, 'u2');
    host.advance(24 * 3_600_000); // 00:30 Friday Berlin: yesterday has a session
    const res = await router.call('GET', '/history', { level: 'view', user: { id: 'u2', name: 'B', role: 'member' } });
    expect((res.body as { stats: { streak: number } }).stats.streak).toBe(1);
  });
});

describe('focus.phase suggestion', () => {
  it('marks every instance for five minutes after a break starts', async () => {
    const { host } = await setup();
    await server.on!['focus.phase']!({ phase: 'break' }, host);
    expect(host.pushed.filter((p) => (p.data as { suggest: boolean }).suggest).map((p) => p.instanceId).sort()).toEqual(['i1', 'i2']);
    host.advance(6 * 60_000);
    await server.jobs!['tick']!({ host, instance: null, signal: new AbortController().signal });
    expect((host.pushed.at(-1)!.data as { suggest: boolean }).suggest).toBe(false);
  });

  it('a new work phase clears it', async () => {
    const { host } = await setup();
    await server.on!['focus.phase']!({ phase: 'break' }, host);
    await server.on!['focus.phase']!({ phase: 'work' }, host);
    expect((host.pushed.at(-1)!.data as { suggest: boolean }).suggest).toBe(false);
  });
});

describe('reminder job', () => {
  const run = (host: Awaited<ReturnType<typeof setup>>['host']) =>
    server.jobs!['tick']!({ host, instance: null, signal: new AbortController().signal });
  const on = { reminder: true, reminderEveryMin: 60, reminderStartHour: 9, reminderEndHour: 17 };

  it('is off by default', async () => {
    const { host } = await setup();
    await run(host);
    expect(host.notified).toHaveLength(0);
  });

  it('notifies once per slot, only the owner, weekdays within hours', async () => {
    const { host } = await setup(new Date('2026-03-04T10:01:00Z'));
    host.setInstances([{ id: 'i1', ownerId: 'u1', pageId: 'p1', settings: on }]);
    await run(host);
    await run(host);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ userIds: ['u1'], titleKey: 'm.breathe.notify.title' });
    host.advance(60 * 60_000);
    await run(host);
    expect(host.notified).toHaveLength(2);
  });

  it('weekdays only can be switched off, and an end hour not after the start is rejected', async () => {
    const { host } = await setup(new Date('2026-03-07T10:01:00Z')); // Saturday
    host.setInstances([{ id: 'i1', ownerId: 'u1', pageId: 'p1', settings: { ...on, reminderWeekdaysOnly: false } }]);
    await run(host);
    expect(host.notified).toHaveLength(1);
    expect(settings.safeParse({ reminderStartHour: 10, reminderEndHour: 10 }).success).toBe(false);
    expect(settings.safeParse({ reminderStartHour: 9, reminderEndHour: 17 }).success).toBe(true);
  });

  it('skips weekends, off-hours and late first sight of a slot', async () => {
    const { host } = await setup(new Date('2026-03-07T10:01:00Z')); // Saturday
    host.setInstances([{ id: 'i1', ownerId: 'u1', pageId: 'p1', settings: on }]);
    await run(host);
    host.setNow(new Date('2026-03-04T20:00:00Z'));
    await run(host);
    host.setNow(new Date('2026-03-04T10:40:00Z')); // 40 min into the slot: recorded silently
    await run(host);
    expect(host.notified).toHaveLength(0);
  });

  it('uses the user zone', async () => {
    const { host } = await setup(new Date('2026-03-04T08:01:00Z')); // 09:01 Berlin, before 9 in UTC
    host.setInstances([{ id: 'i2', ownerId: 'u2', pageId: 'p2', settings: on }]);
    await run(host);
    expect(host.notified).toHaveLength(1);
  });
});
