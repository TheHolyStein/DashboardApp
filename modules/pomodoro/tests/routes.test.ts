import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { Mine, PresetList, Snapshot, Stats } from '../manifest.js';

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
  const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, user = 'u1', level: 'view' | 'edit' = 'edit') =>
    router.call(method, path, { level, user: { id: user }, ...(body === undefined ? {} : { body }) });
  const act = (type: string, label?: string, user = 'u1') => call('POST', '/action', label === undefined ? { type } : { type, label }, user);
  return { host, router, tick, call, act };
}

const NEW_PRESET = { name: 'Sprint', workMin: 10, shortMin: 2, longMin: 8, longEvery: 3, autoBreak: true, autoWork: false, goal: 3 };

describe('POST /action', () => {
  it('start uses the seeded Classic preset and publishes focus.phase', async () => {
    const { host, act, call } = await setup();
    const res = await act('start', 'Report');
    const body = res.body as Snapshot;
    expect(body).toMatchObject({ phase: 'work', totalSec: 1500, goal: 8, endsAt: new Date(START.getTime() + 25 * MIN).toISOString() });
    expect(((await call('GET', '/mine', undefined, 'u1', 'view')).body as Mine)).toMatchObject({ label: 'Report', preset: { id: 'classic' } });
    expect(host.published).toEqual([{ name: 'focus.phase', payload: { phase: 'work' } }]);
    expect(host.pushed.filter((p) => p.instanceId === 'i1')).toHaveLength(1);
    expect(host.pushed.some((p) => p.instanceId === 'i2')).toBe(false);
  });

  it('a no-op action pushes nothing; two users have separate timers', async () => {
    const { host, act } = await setup();
    await act('start');
    host.pushed.length = 0;
    await act('resume');
    expect(host.pushed).toEqual([]);
    expect((await act('skip', undefined, 'u2')).body).toMatchObject({ phase: 'idle' });
  });

  it('rejects tick and a long label with 422, a viewer with 403', async () => {
    const { call } = await setup();
    expect((await call('POST', '/action', { type: 'tick' })).status).toBe(422);
    expect((await call('POST', '/action', { type: 'start', label: 'x'.repeat(61) })).status).toBe(422);
    expect((await call('POST', '/action', { type: 'start' }, 'u1', 'view')).status).toBe(403);
  });

  it('a started label becomes a recent label; an empty label clears it', async () => {
    const { call, act } = await setup();
    await act('start', 'Report');
    expect(((await call('GET', '/presets', undefined, 'u1', 'view')).body as PresetList).labels).toEqual(['Report']);
    await act('reset');
    await act('start', '');
    expect(((await call('GET', '/mine', undefined, 'u1', 'view')).body as Mine).label).toBeNull();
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

  it('a finished round publishes, notifies the owner only, waits for the break and logs a labeled session', async () => {
    const { host, call, act, tick } = await setup();
    await act('start', 'Report');
    host.advance(25 * MIN);
    host.published.length = 0;
    await tick();
    expect(host.published.map((p) => p.name)).toEqual(['timer.finished', 'focus.phase']);
    expect(host.published[0]).toMatchObject({ payload: { label: 'Focus' } });
    expect(host.notified).toEqual([expect.objectContaining({ titleKey: 'm.pomodoro.notify.workEnded', userIds: ['u1'] })]);
    const pushed = host.pushed.filter((p) => p.instanceId === 'i1').at(-1)!.data as Snapshot;
    expect(pushed).toMatchObject({ phase: 'break', endsAt: null, pausedRemainingSec: 300, round: 1, completedToday: 1 });
    const stats = (await call('GET', '/stats', undefined, 'u1', 'view')).body as Stats;
    expect(stats.today).toEqual({ rounds: 1, goal: 8 });
    expect(stats.labels).toEqual([{ label: 'Report', minutes: 25 }]);
    expect(stats.days.at(-1)).toEqual({ date: '2026-01-01', minutes: 25, rounds: 1 });
    expect(((await call('GET', '/stats', undefined, 'u2', 'view')).body as Stats).labels).toEqual([]);
  });

  it('skip does not notify or log; resuming the waiting break runs it to its end', async () => {
    const { host, act, tick } = await setup();
    await act('start');
    await act('skip');
    expect(host.notified).toEqual([]);
    host.advance(5 * MIN);
    await tick();
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ titleKey: 'm.pomodoro.notify.breakEnded' });
  });

  it('completedToday resets at local midnight of the owner zone', async () => {
    const { host, act, tick } = await setup({ timeZone: 'Asia/Kolkata', now: new Date('2026-01-01T17:00:00.000Z') });
    await act('start');
    host.advance(25 * MIN);
    await tick();
    host.pushed.length = 0;
    host.setNow(new Date('2026-01-01T18:31:00.000Z'));
    await tick();
    expect(host.pushed.filter((p) => p.instanceId === 'i1').at(-1)!.data).toMatchObject({ completedToday: 0, round: 1 });
  });
});

describe('presets', () => {
  it('seeds two defaults for each user', async () => {
    const { call } = await setup();
    const list = (await call('GET', '/presets', undefined, 'u1', 'view')).body as PresetList;
    expect(list.presets.map((p) => p.name)).toEqual(['Classic 25/5/15 every 4', 'Deep work 50/10/30 every 3']);
    expect(list.activeId).toBe('classic');
  });

  it('create, patch, switch while idle, refuse switch while running, delete', async () => {
    const { host, call, act } = await setup();
    const made = (await call('POST', '/presets', NEW_PRESET)).body as PresetList;
    const id = made.presets.at(-1)!.id;
    const patched = (await call('PATCH', `/presets/${id}`, { workMin: 12 })).body as PresetList;
    expect(patched.presets.at(-1)).toMatchObject({ name: 'Sprint', workMin: 12 });
    host.pushed.length = 0;
    const sw = (await call('PUT', '/presets/active', { id })).body as PresetList;
    expect(sw.activeId).toBe(id);
    expect(host.pushed.at(-1)!.data).toMatchObject({ totalSec: 720, goal: 3 });
    await act('start');
    expect((await call('PUT', '/presets/active', { id: 'classic' })).status).toBe(409);
    expect((await call('DELETE', `/presets/${id}`)).status).toBe(409);
    expect((await call('DELETE', '/presets/deep')).status).toBe(204);
    await act('reset');
    expect((await call('DELETE', `/presets/${id}`)).status).toBe(204);
    expect(((await call('GET', '/presets', undefined, 'u1', 'view')).body as PresetList)).toMatchObject({ activeId: 'classic', presets: [{ id: 'classic' }] });
  });

  it('the last preset cannot be deleted; bad bodies 422; unknown ids 404; viewer 403; users are separate', async () => {
    const { call } = await setup();
    await call('DELETE', '/presets/deep');
    expect((await call('DELETE', '/presets/classic')).status).toBe(422);
    expect((await call('POST', '/presets', { ...NEW_PRESET, workMin: 0 })).status).toBe(422);
    expect((await call('PATCH', '/presets/classic', {})).status).toBe(422);
    expect((await call('PATCH', '/presets/nope', { goal: 2 })).status).toBe(404);
    expect((await call('PUT', '/presets/active', { id: 'nope' })).status).toBe(404);
    expect((await call('POST', '/presets', NEW_PRESET, 'u1', 'view')).status).toBe(403);
    expect(((await call('GET', '/presets', undefined, 'u2', 'view')).body as PresetList).presets).toHaveLength(2);
  });

  it('a long break follows the active preset', async () => {
    const { host, call, act, tick } = await setup();
    const id = ((await call('POST', '/presets', { ...NEW_PRESET, autoBreak: true, longEvery: 2 })).body as PresetList).presets.at(-1)!.id;
    await call('PUT', '/presets/active', { id });
    for (let i = 0; i < 2; i++) {
      await act('start');
      host.advance(10 * MIN);
      await tick();
      host.advance(8 * MIN);
      await tick();
    }
    const snap = (await act('reset')).body as Snapshot;
    expect(snap.round).toBe(2);
  });
});

describe('privacy', () => {
  it('label, preset name and sound never appear in a pushed snapshot or notification', async () => {
    const { host, call, act, tick } = await setup();
    await call('PATCH', '/presets/classic', { name: 'SecretPreset' });
    await call('PUT', '/sound', { kind: 'digital', volume: 33, tick: true });
    await act('start', 'SecretTask');
    host.advance(25 * MIN);
    await tick();
    expect(host.pushed.length).toBeGreaterThan(2);
    const all = JSON.stringify([host.pushed, host.published, host.notified]);
    for (const secret of ['SecretTask', 'SecretPreset', 'digital', '"sound"', '"preset"']) expect(all).not.toContain(secret);
    const mine = (await call('GET', '/mine', undefined, 'u1', 'view')).body as Mine;
    expect(mine).toMatchObject({ label: 'SecretTask', preset: { name: 'SecretPreset' }, sound: { kind: 'digital' } });
    expect(((await call('GET', '/mine', undefined, 'u2', 'view')).body as Mine)).toMatchObject({ label: null, preset: { name: 'Classic 25/5/15 every 4' } });
  });
});

describe('outage catch-up', () => {
  it('a 6 h outage with auto-start on logs one round, notifies once and goes idle', async () => {
    const { host, call, act, tick } = await setup();
    const id = ((await call('POST', '/presets', { ...NEW_PRESET, autoBreak: true, autoWork: true })).body as PresetList).presets.at(-1)!.id;
    await call('PUT', '/presets/active', { id });
    await act('start', 'X');
    host.notified.length = 0;
    host.advance(6 * 60 * MIN);
    await tick();
    expect(host.notified).toHaveLength(1);
    const snap = host.pushed.filter((p) => p.instanceId === 'i1').at(-1)!.data as Snapshot;
    expect(snap).toMatchObject({ phase: 'idle', round: 1, completedToday: 1 });
    expect(((await call('GET', '/stats', undefined, 'u1', 'view')).body as Stats).today.rounds).toBe(1);
  });

  it('reset clears the label', async () => {
    const { call, act } = await setup();
    await act('start', 'Report');
    await act('reset');
    expect(((await call('GET', '/mine', undefined, 'u1', 'view')).body as Mine).label).toBeNull();
  });
});

describe('sound', () => {
  it('saves per user, pushes it in the snapshot and validates', async () => {
    const { call } = await setup();
    const res = await call('PUT', '/sound', { kind: 'soft', volume: 30, tick: true });
    expect(res.status).toBe(200);
    expect(((await call('GET', '/mine', undefined, 'u1', 'view')).body as Mine).sound).toEqual({ kind: 'soft', volume: 30, tick: true });
    expect((await call('PUT', '/sound', { kind: 'loud', volume: 30, tick: true })).status).toBe(422);
    expect((await call('PUT', '/sound', { kind: 'soft', volume: 101, tick: true })).status).toBe(422);
    expect((await call('PUT', '/sound', { kind: 'soft', volume: 30, tick: true }, 'u1', 'view')).status).toBe(403);
    expect(((await call('GET', '/mine', undefined, 'u2', 'view')).body as Mine).sound.kind).toBe('bell');
  });
});

describe('GET /stats', () => {
  it('answers 14 days by default and honors days', async () => {
    const { call } = await setup();
    expect(((await call('GET', '/stats', undefined, 'u1', 'view')).body as Stats).days).toHaveLength(14);
    const r = await createMockRouter(server, (await setup()).host).call('GET', '/stats', { level: 'view', query: { days: 0 } });
    expect(r.status).toBe(422);
  });
});
