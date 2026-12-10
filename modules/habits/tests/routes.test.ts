import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost, type MockRouter } from '@dash/module-kit/testing';
import type { ModuleInstance } from '@dash/contract';
import server from '../server/index.js';
import type { HabitList, Snapshot } from '../manifest.js';

const USER_ZONE = 'Europe/Berlin';
const INSTANCE: ModuleInstance = { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} };

async function setup(now: string, opts: { zone?: string; instances?: ModuleInstance[] } = {}): Promise<{ host: MockHost; router: MockRouter }> {
  const host = await createMockHostWithSetup(server, {
    now: new Date(now),
    prepare: (h) => {
      h.setUsers([
        { id: 'u1', name: 'Dana', handle: 'dana', timeZone: opts.zone ?? USER_ZONE },
        { id: 'u2', name: 'Eli', handle: 'eli', timeZone: 'UTC' },
      ]);
      h.setInstances(opts.instances ?? [INSTANCE]);
    },
  });
  return { host, router: createMockRouter(server, host) };
}

const lastSnapshot = (host: MockHost): Snapshot => host.pushed.at(-1)?.data as Snapshot;

async function createHabit(router: MockRouter, body: Record<string, unknown>, userId = 'u1'): Promise<string> {
  const res = await router.call('POST', '/habits', { level: 'edit', user: { id: userId }, body: { title: 'Read', ...body } });
  expect(res.status).toBe(200);
  const list = res.body as HabitList;
  return list.habits.find((h) => h.title === (body['title'] ?? 'Read'))!.id;
}

describe('habits routes', () => {
  it('creates a habit and pushes one snapshot for the instance', async () => {
    const { host, router } = await setup('2026-11-18T10:00:00Z');
    const res = await router.call('POST', '/habits', { level: 'edit', body: { title: 'Water', icon: '💧', daysMask: 0b0011111 } });
    expect(res.status).toBe(200);
    const list = res.body as HabitList;
    expect(list.date).toBe('2026-11-18');
    expect(list.habits).toHaveLength(1);
    expect(list.habits[0]).toMatchObject({ title: 'Water', scheduledToday: true, doneToday: false, current: 0, best: 0 });
    expect(host.pushed).toHaveLength(1);
    expect(host.pushed[0]).toMatchObject({ instanceId: 'i1' });
    expect(lastSnapshot(host)).toMatchObject({ date: '2026-11-18', habits: [{ title: 'Water', scheduledToday: true }] });
  });

  it('lists the heatmap for 84 days ending today, oldest first', async () => {
    const { router } = await setup('2026-11-18T10:00:00Z');
    await createHabit(router, { title: 'Stretch' });
    const res = await router.call('GET', '/habits', { level: 'view' });
    const habit = (res.body as HabitList).habits[0]!;
    expect(habit.heatmap).toHaveLength(84);
    expect(habit.heatmap[0]!.date).toBe('2026-08-27');
    expect(habit.heatmap.at(-1)).toMatchObject({ date: '2026-11-18', scheduled: true, done: false });
  });

  it('checks a habit for today and for the previous six days, and the streak follows', async () => {
    const { host, router } = await setup('2026-11-18T10:00:00Z');
    const id = await createHabit(router, { title: 'Walk' });
    for (const date of ['2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18']) {
      expect((await router.call('PUT', `/habits/${id}/check`, { level: 'edit', body: { date, done: true } })).status).toBe(200);
    }
    const body = (await router.call('GET', '/habits', { level: 'view' })).body as HabitList;
    expect(body.habits[0]).toMatchObject({ doneToday: true, current: 4, best: 4 });
    expect(lastSnapshot(host).habits[0]).toMatchObject({ doneToday: true, current: 4 });
  });

  it('check older than 6 days → 422', async () => {
    const { router } = await setup('2026-11-18T10:00:00Z');
    const id = await createHabit(router, { title: 'Walk' });
    expect((await router.call('PUT', `/habits/${id}/check`, { level: 'edit', body: { date: '2026-11-11', done: true } })).status).toBe(422);
    expect((await router.call('PUT', `/habits/${id}/check`, { level: 'edit', body: { date: '2026-11-12', done: true } })).status).toBe(200);
    expect((await router.call('PUT', `/habits/${id}/check`, { level: 'edit', body: { date: '2026-11-19', done: true } })).status).toBe(422);
    expect((await router.call('PUT', `/habits/${id}/check`, { level: 'edit', body: { date: '2026-02-30', done: true } })).status).toBe(422);
  });

  it('a habit of another user is not found, and a viewer gets 403', async () => {
    const { router } = await setup('2026-11-18T10:00:00Z');
    const id = await createHabit(router, { title: 'Walk' });
    expect((await router.call('PUT', `/habits/${id}/check`, { level: 'edit', user: { id: 'u2' }, body: { date: '2026-11-18', done: true } })).status).toBe(404);
    expect((await router.call('PATCH', `/habits/${id}`, { level: 'edit', user: { id: 'u2' }, body: { title: 'x' } })).status).toBe(404);
    expect((await router.call('POST', '/habits', { level: 'view', body: { title: 'x' } })).status).toBe(403);
    expect((await router.call('PUT', `/habits/${id}/check`, { level: 'view', body: { date: '2026-11-18', done: true } })).status).toBe(403);
  });

  it('an archived habit leaves the snapshot and cannot be checked', async () => {
    const { host, router } = await setup('2026-11-18T10:00:00Z');
    const id = await createHabit(router, { title: 'Walk' });
    const res = await router.call('PATCH', `/habits/${id}`, { level: 'edit', body: { archived: true } });
    expect(res.status).toBe(200);
    expect(lastSnapshot(host).habits).toEqual([]);
    expect((await router.call('PUT', `/habits/${id}/check`, { level: 'edit', body: { date: '2026-11-18', done: true } })).status).toBe(422);
  });

  it('an empty patch is rejected with 422', async () => {
    const { router } = await setup('2026-11-18T10:00:00Z');
    const id = await createHabit(router, { title: 'Walk' });
    expect((await router.call('PATCH', `/habits/${id}`, { level: 'edit', body: {} })).status).toBe(422);
  });

  it('an unchanged midnight tick pushes nothing again', async () => {
    const { host, router } = await setup('2026-11-18T10:00:00Z');
    await createHabit(router, { title: 'Walk' });
    const ctx = { host, instance: null, signal: new AbortController().signal };
    const before = host.pushed.length;
    await server.jobs!['midnight']!(ctx);
    expect(host.pushed).toHaveLength(before);
  });

  it('the midnight tick re-pushes when the local date changes (user zone, not UTC)', async () => {
    // 22:30Z is 23:30 in Berlin on 18 Nov; 23:30Z is 00:30 on 19 Nov.
    const { host, router } = await setup('2026-11-18T22:30:00Z');
    await createHabit(router, { title: 'Walk' });
    expect(lastSnapshot(host).date).toBe('2026-11-18');
    host.setNow(new Date('2026-11-18T23:30:00Z'));
    await server.jobs!['midnight']!({ host, instance: null, signal: new AbortController().signal });
    expect(lastSnapshot(host)).toMatchObject({ date: '2026-11-19', habits: [{ scheduledToday: true, doneToday: false }] });
  });

  it('the spring-forward day counts six days back across the DST change (Berlin)', async () => {
    // 2026-03-29T22:30Z is 00:30 CEST on 30 March, the day after the clock moved.
    const { host, router } = await setup('2026-03-29T22:30:00Z');
    const id = await createHabit(router, { title: 'Walk' });
    expect(lastSnapshot(host).date).toBe('2026-03-30');
    expect((await router.call('PUT', `/habits/${id}/check`, { level: 'edit', body: { date: '2026-03-24', done: true } })).status).toBe(200);
    expect((await router.call('PUT', `/habits/${id}/check`, { level: 'edit', body: { date: '2026-03-23', done: true } })).status).toBe(422);
  });

  it('the fall-back day counts local dates (New York)', async () => {
    // 2026-11-02T04:30Z is 23:30 EST on 1 Nov; 2026-11-02T05:30Z is 00:30 on 2 Nov.
    const { host, router } = await setup('2026-11-02T04:30:00Z', { zone: 'America/New_York' });
    await createHabit(router, { title: 'Walk' });
    expect(lastSnapshot(host).date).toBe('2026-11-01');
    host.setNow(new Date('2026-11-02T05:30:00Z'));
    await server.jobs!['midnight']!({ host, instance: null, signal: new AbortController().signal });
    expect(lastSnapshot(host).date).toBe('2026-11-02');
  });

  it('with no instance placed, a midnight tick pushes nothing', async () => {
    const { host, router } = await setup('2026-11-18T10:00:00Z');
    await createHabit(router, { title: 'Walk' });
    host.setInstances([]);
    const before = host.pushed.length;
    await server.jobs!['midnight']!({ host, instance: null, signal: new AbortController().signal });
    expect(host.pushed).toHaveLength(before);
  });
});
