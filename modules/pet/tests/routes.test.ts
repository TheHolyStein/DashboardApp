import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { Snapshot } from '../manifest.js';

const START = new Date('2026-12-12T10:00:00.000Z');
const MIN = 60_000;

async function setup() {
  const host = await createMockHostWithSetup(server, { now: START });
  const router = createMockRouter(server, host);
  const send = async (name: string, payload: unknown) => {
    await server.on![name as 'timer.finished']!(payload as never, host);
  };
  const last = () => host.pushed[host.pushed.length - 1]!.data as Snapshot;
  return { host, router, send, last };
}

describe('state and actions', () => {
  it('does not push in setup; the first job run pushes the snapshot once', async () => {
    const { host } = await setup();
    expect(host.pushed).toHaveLength(0);
    const run = () => server.jobs!['hungry']!({ host, instance: null, signal: new AbortController().signal });
    await run();
    expect(host.pushed[0]?.instanceId).toBeNull();
    const n = host.pushed.length;
    await run();
    expect(host.pushed).toHaveLength(n);
  });

  it('creates a default pet', async () => {
    const { router } = await setup();
    const res = await router.call('GET', '/state', { level: 'view' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Pip', species: 'blob', xp: 0, stats: { hunger: 80 } });
  });

  it('feed raises fullness, gives xp, logs who and starts a cooldown', async () => {
    const { host, router } = await setup();
    await router.call('GET', '/state', { level: 'view' }); // creates the pet
    host.advance(10 * 60 * MIN); // 10 h: fullness 80 -> 40
    const res = await router.call('POST', '/action', { level: 'edit', body: { type: 'feed' }, user: { name: 'Dani' } });
    expect(res.status).toBe(200);
    const s = res.body as Snapshot;
    expect(s.stats.hunger).toBeCloseTo(70);
    expect(s.xp).toBe(5);
    expect(s.log[0]).toMatchObject({ kind: 'feed', who: 'Dani' });
    expect(s.cooldowns.feed).toBe(new Date(host.now().getTime() + 30 * MIN).toISOString());
  });

  it('enforces the cooldown server-side per action', async () => {
    const { host, router } = await setup();
    const call = (type: string) => router.call('POST', '/action', { level: 'edit', body: { type } });
    expect((await call('feed')).status).toBe(200);
    expect((await call('feed')).status).toBe(409);
    expect((await call('play')).status).toBe(200);
    host.advance(30 * MIN);
    expect((await call('feed')).status).toBe(200);
  });

  it('403 at view, 422 on a bad body', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/action', { level: 'view', body: { type: 'feed' } })).status).toBe(403);
    expect((await router.call('POST', '/action', { level: 'edit', body: { type: 'dance' } })).status).toBe(422);
    expect((await router.call('PATCH', '/pet', { level: 'view', body: { name: 'x' } })).status).toBe(403);
    expect((await router.call('PATCH', '/pet', { level: 'edit', body: {} })).status).toBe(422);
    expect((await router.call('PATCH', '/pet', { level: 'edit', body: { name: '  ' } })).status).toBe(422);
  });

  it('renames and changes species', async () => {
    const { router, last } = await setup();
    const res = await router.call('PATCH', '/pet', { level: 'edit', body: { name: ' Momo ', species: 'cat' } });
    expect(res.body).toMatchObject({ name: 'Momo', species: 'cat' });
    expect(last()).toMatchObject({ name: 'Momo', species: 'cat' });
  });

  it('keeps only the last 20 log entries', async () => {
    const { host, send, last } = await setup();
    for (let i = 0; i < 25; i++) {
      host.advance(5 * MIN);
      await send('timer.finished', { id: `t${i}`, label: 'Focus' });
    }
    expect(last().log).toHaveLength(20);
    expect(host.store.db.all('SELECT id FROM m_pet_log')).toHaveLength(20);
  });
});

describe('events', () => {
  it('timer.finished, todo done and focus work feed the pet; other events do nothing', async () => {
    const { send, last } = await setup();
    await send('timer.finished', { id: 'a', label: 'Tea' });
    expect(last().xp).toBe(5);
    expect(last().stats.happiness).toBe(90);
    await send('todo.changed', { itemId: 'x', kind: 'created' });
    expect(last().xp).toBe(5);
    await send('todo.changed', { itemId: 'x', kind: 'done' });
    expect(last().xp).toBe(8);
    expect(last().stats.hunger).toBe(90);
    await send('focus.phase', { phase: 'break' });
    expect(last().xp).toBe(8);
    await send('focus.phase', { phase: 'work' });
    expect(last().xp).toBe(10);
    expect(last().log.map((e) => e.kind)).toEqual(['focus', 'todo', 'timer']);
    expect(last().log[0]?.who).toBeNull();
  });
});

describe('reward limits', () => {
  it('rewards a todo id once per day, however often it is toggled', async () => {
    const { host, send, last } = await setup();
    for (let i = 0; i < 5; i++) await send('todo.changed', { itemId: 'a', kind: 'done' });
    expect(last().xp).toBe(3);
    await send('todo.changed', { itemId: 'b', kind: 'done' });
    expect(last().xp).toBe(6);
    host.advance(24 * 60 * MIN);
    await send('todo.changed', { itemId: 'a', kind: 'done' });
    expect(last().xp).toBe(9);
  });

  it('rewards timers and focus rounds at most once per 5 minutes', async () => {
    const { host, send, last } = await setup();
    await send('timer.finished', { id: '1', label: 'x' });
    host.advance(1000);
    await send('timer.finished', { id: '2', label: 'x' });
    expect(last().xp).toBe(5);
    host.advance(5 * MIN);
    await send('timer.finished', { id: '3', label: 'x' });
    expect(last().xp).toBe(10);
    await send('focus.phase', { phase: 'work' });
    await send('focus.phase', { phase: 'work' });
    expect(last().xp).toBe(12);
    expect(last().log).toHaveLength(3);
  });

  it('bounds the stored todo ids', async () => {
    const { host, send } = await setup();
    for (let i = 0; i < 230; i++) await send('todo.changed', { itemId: `t${i}`, kind: 'done' });
    const state = await host.store.get<{ rewards: { todos: string[] } }>('pet');
    expect(state?.rewards.todos).toHaveLength(200);
  });
});

describe('hungry job', () => {
  it('notifies once per day when fullness is below 20', async () => {
    const { host } = await setup();
    const run = () => server.jobs!['hungry']!({ host, instance: null, signal: new AbortController().signal });
    await run();
    expect(host.notified).toHaveLength(0);
    host.advance(16 * 60 * MIN); // 80 - 64 = 16
    await run();
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ titleKey: 'm.pet.notify.hungry', vars: { name: 'Pip' } });
    await run();
    expect(host.notified).toHaveLength(1);
    host.advance(24 * 60 * MIN);
    await run();
    expect(host.notified).toHaveLength(2);
  });
});
