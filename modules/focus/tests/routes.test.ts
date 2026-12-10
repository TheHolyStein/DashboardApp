import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { Snapshot, Stats } from '../manifest.js';

const START = new Date('2026-01-01T12:00:00.000Z');
const MIN = 60_000;

async function setup(opts: { timeZone?: string; now?: Date } = {}) {
  const host = await createMockHostWithSetup(server, {
    now: opts.now ?? START,
    prepare: (h) => {
      h.setInstances([
        { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} },
        { id: 'i2', ownerId: 'u2', pageId: 'p2', settings: {} },
      ]);
      h.setUsers([
        { id: 'u1', name: 'One', handle: 'one', timeZone: opts.timeZone ?? 'UTC' },
        { id: 'u2', name: 'Two', handle: 'two' },
      ]);
    },
  });
  const router = createMockRouter(server, host);
  const tick = () => server.jobs!['tick']!({ host, instance: null, signal: new AbortController().signal });
  return { host, router, tick };
}

const act = (router: ReturnType<typeof createMockRouter>, type: string, user = 'u1') =>
  router.call('POST', '/action', { level: 'edit', body: { type }, user: { id: user } });

describe('POST /action', () => {
  it('start -> work with endsAt now + 25 min, publishes focus.phase and pushes one snapshot', async () => {
    const { host, router } = await setup();
    const res = await act(router, 'start');
    expect(res.status).toBe(200);
    const body = res.body as Snapshot;
    expect(body).toMatchObject({ phase: 'work', endsAt: new Date(START.getTime() + 25 * MIN).toISOString(), completedToday: 0, round: 0 });
    expect(host.published).toEqual([{ name: 'focus.phase', payload: { phase: 'work' } }]);
    expect(host.pushed.filter((p) => p.instanceId === 'i1')).toEqual([{ instanceId: 'i1', data: body }]);
    expect(host.pushed.some((p) => p.instanceId === 'i2')).toBe(false);
  });

  it('a no-op action answers the current state and pushes nothing', async () => {
    const { host, router } = await setup();
    await act(router, 'start');
    host.pushed.length = 0;
    host.published.length = 0;
    const res = await act(router, 'resume'); // not paused
    expect(res.status).toBe(200);
    expect(host.pushed).toEqual([]);
    expect(host.published).toEqual([]);
  });

  it('two devices see the same state', async () => {
    const { router } = await setup();
    await act(router, 'start');
    const paused = (await act(router, 'pause')).body as Snapshot; // "phone"
    const resumed = (await act(router, 'resume')).body as Snapshot; // "PC" sees the phone's pause and resumes it
    expect(paused.pausedRemainingSec).toBe(25 * 60);
    expect(resumed).toMatchObject({ pausedRemainingSec: null, endsAt: new Date(START.getTime() + 25 * MIN).toISOString() });
  });

  it('another user has a separate timer', async () => {
    const { router } = await setup();
    await act(router, 'start', 'u1');
    expect((await act(router, 'skip', 'u2')).body).toMatchObject({ phase: 'idle' });
  });

  it('rejects an unknown action with 422 and a viewer with 403', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/action', { level: 'edit', body: { type: 'tick' } })).status).toBe(422);
    expect((await router.call('POST', '/action', { level: 'view', body: { type: 'start' } })).status).toBe(403);
  });
});

describe('tick job', () => {
  it('first tick pushes every instance once, a quiet tick pushes nothing', async () => {
    const { host, tick } = await setup();
    await tick();
    expect(host.pushed.map((p) => p.instanceId).sort()).toEqual(['i1', 'i2']);
    host.pushed.length = 0;
    host.advance(5_000);
    await tick();
    expect(host.pushed).toEqual([]);
  });

  it('a finished round publishes work-ended as timer.finished Focus, notifies the owner, starts the break and logs the session', async () => {
    const { host, router, tick } = await setup();
    await act(router, 'start');
    host.advance(25 * MIN);
    await tick();
    expect(host.published.map((p) => p.name)).toEqual(['focus.phase', 'timer.finished', 'focus.phase']);
    expect(host.published[1]).toMatchObject({ payload: { label: 'Focus' } });
    expect(host.published[2]).toMatchObject({ payload: { phase: 'break' } });
    expect(host.notified).toEqual([
      expect.objectContaining({ level: 'info', titleKey: 'm.focus.notify.workEnded', userIds: ['u1'] }),
    ]);
    const pushed = host.pushed.filter((p) => p.instanceId === 'i1').at(-1)!.data as Snapshot;
    expect(pushed).toMatchObject({ phase: 'break', round: 1, completedToday: 1 });
    const stats = (await router.call('GET', '/stats', { level: 'view', query: { days: 1 }, user: { id: 'u1' } })).body as Stats;
    expect(stats.days).toEqual([{ date: '2026-01-01', minutes: 25 }]);
  });

  it('break end publishes timer.finished Break and goes idle when autoStartNext is off', async () => {
    const { host, router, tick } = await setup();
    await act(router, 'start');
    host.advance(25 * MIN);
    await tick();
    host.advance(5 * MIN);
    host.published.length = 0;
    await tick();
    expect(host.published.map((p) => p.name)).toEqual(['timer.finished', 'focus.phase']);
    expect(host.published[0]).toMatchObject({ payload: { label: 'Break' } });
    expect(host.published[1]).toMatchObject({ payload: { phase: 'idle' } });
  });

  it('completedToday resets at local midnight of the user time zone', async () => {
    // Asia/Kolkata is UTC+5:30: the round starts 22:30 local on 1 Jan and ends 22:55; local midnight is 18:30 UTC.
    const { host, router, tick } = await setup({ timeZone: 'Asia/Kolkata', now: new Date('2026-01-01T17:00:00.000Z') });
    await act(router, 'start');
    host.advance(25 * MIN); // 17:25 UTC
    await tick();
    host.pushed.length = 0;
    host.setNow(new Date('2026-01-01T18:31:00.000Z')); // 00:01 on 2 Jan local
    await tick();
    const pushed = host.pushed.filter((p) => p.instanceId === 'i1').at(-1)!.data as Snapshot;
    expect(pushed).toMatchObject({ completedToday: 0, round: 1 });
  });

  it('tick on a store with no state publishes and notifies nothing', async () => {
    const { host, tick } = await setup();
    host.published.length = 0;
    await tick();
    expect(host.published).toEqual([]);
    expect(host.notified).toEqual([]);
  });
});

describe('GET /stats', () => {
  it('answers 14 days by default, oldest first, with zero days', async () => {
    const { router } = await setup();
    const stats = (await router.call('GET', '/stats', { level: 'view', user: { id: 'u1' } })).body as Stats;
    expect(stats.days).toHaveLength(14);
    expect(stats.days.at(-1)).toEqual({ date: '2026-01-01', minutes: 0 });
    expect(stats.days[0]!.date).toBe('2025-12-19');
  });

  it('rejects a view of more than 90 days', async () => {
    const { router } = await setup();
    expect((await router.call('GET', '/stats', { level: 'view', query: { days: 91 }, user: { id: 'u1' } })).status).toBe(422);
  });
});

describe('catch-up and session times', () => {
  it('an action first catches up the phases that ended while the server was not ticking', async () => {
    const { host, router } = await setup();
    await act(router, 'start');
    host.advance(26 * MIN); // the work phase ended at 25 min; no tick ran
    const res = await act(router, 'pause');
    expect(res.body).toMatchObject({ phase: 'break', completedToday: 1, round: 1, pausedRemainingSec: 4 * 60, endsAt: null });
    expect(host.published.map((p) => p.name)).toEqual(['focus.phase', 'timer.finished', 'focus.phase']);
    expect(host.store.db.all('SELECT minutes FROM m_focus_sessions')).toEqual([{ minutes: 25 }]);
  });

  it('server down across two work phases logs two sessions on their own start times, bucketed by the owner zone', async () => {
    // Europe/Berlin is UTC+1 in January: a round starting 22:50 UTC is 23:50 local on 1 Jan.
    const { host, router, tick } = await setup({ timeZone: 'Europe/Berlin', now: new Date('2026-01-01T22:50:00.000Z') });
    host.setInstances([{ id: 'i1', ownerId: 'u1', pageId: 'p1', settings: { autoStartNext: true } }]);
    await act(router, 'start'); // work 22:50-23:15 UTC, break 23:15-23:20, work 23:20-23:45, break 23:45-23:50
    host.setNow(new Date('2026-01-01T23:50:00.000Z'));
    await tick(); // catch-up: four phase ends, then the next work phase starts at 23:50
    const rows = host.store.db.all<{ started_at: string; minutes: number }>(
      'SELECT started_at, minutes FROM m_focus_sessions ORDER BY started_at',
    );
    expect(rows).toEqual([
      { started_at: '2026-01-01T22:50:00.000Z', minutes: 25 },
      { started_at: '2026-01-01T23:20:00.000Z', minutes: 25 },
    ]);
    host.setNow(new Date('2026-01-01T23:51:00.000Z'));
    const stats = (await router.call('GET', '/stats', { level: 'view', query: { days: 2 }, user: { id: 'u1' } })).body as Stats;
    expect(stats.days).toEqual([
      { date: '2026-01-01', minutes: 25 }, // 22:50 UTC is 23:50 local on 1 Jan
      { date: '2026-01-02', minutes: 25 }, // 23:20 UTC is 00:20 local on 2 Jan
    ]);
  });
});
