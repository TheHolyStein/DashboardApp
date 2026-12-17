import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import type { Snapshot } from '../manifest.js';
import server from '../server/index.js';
import { addDays, dayOf, diffDays, dueDay } from '../server/days.js';

const NOW = new Date('2026-12-12T09:00:00Z');
type Role = 'admin' | 'member';
const U1: { id: string; name: string; role: Role } = { id: 'u1', name: 'Mia', role: 'admin' };
const U2: { id: string; name: string; role: Role } = { id: 'u2', name: 'Tom', role: 'member' };

async function setup() {
  const host = await createMockHostWithSetup(server, { now: NOW });
  host.setUsers([
    { id: 'u1', name: 'Mia', handle: 'mia', role: 'admin', timeZone: 'UTC' },
    { id: 'u2', name: 'Tom', handle: 'tom', role: 'member', timeZone: 'UTC' },
  ]);
  const router = createMockRouter(server, host);
  const edit = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, user = U1) =>
    router.call(method, path, { level: 'edit', body, user });
  const view = (path: string) => router.call('GET', path, { level: 'view', user: U2 });
  const list = async () => (await view('/plants')).body as Snapshot;
  const add = async (body: Record<string, unknown>) => ((await edit('POST', '/plants', body)).body as { id: string }).id;
  return { host, router, edit, view, list, add };
}

describe('day math', () => {
  it('adds, diffs and respects zones', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(diffDays('2026-12-15', '2026-12-12')).toBe(3);
    expect(dayOf(new Date('2026-12-12T23:30:00Z'), 'Europe/Berlin')).toBe('2026-12-13');
    expect(dayOf(new Date('2026-12-12T23:30:00Z'), 'Not/AZone')).toBe('2026-12-12');
    expect(dueDay('2026-12-01', null, 0, 'UTC')).toBeNull();
    expect(dueDay('2026-12-01', '2026-12-10T05:00:00Z', 7, 'UTC')).toBe('2026-12-17');
  });
});

describe('plants routes', () => {
  it('computes overdue / today / later and sorts overdue first', async () => {
    const { add, list } = await setup();
    await add({ name: 'Later', waterEvery: 10, lastWatered: '2026-12-11' }); // due 12-21 -> +9
    await add({ name: 'Today', waterEvery: 3, lastWatered: '2026-12-09' }); // due 12-12 -> 0
    await add({ name: 'Late', waterEvery: 5, lastWatered: '2026-12-04' }); // due 12-09 -> -3
    const s = await list();
    expect(s.today).toBe('2026-12-12');
    expect(s.plants.map((p) => [p.name, p.waterDays])).toEqual([['Late', -3], ['Today', 0], ['Later', 9]]);
  });

  it('a never-watered plant is due from its creation day', async () => {
    const { add, list } = await setup();
    await add({ name: 'New', waterEvery: 2 });
    expect((await list()).plants[0]?.waterDays).toBe(2);
  });

  it('watering records who, undo removes the last event', async () => {
    const { host, add, edit, list, view } = await setup();
    const id = await add({ name: 'Fern', waterEvery: 2, fertEvery: 30, lastWatered: '2026-12-01' });
    expect((await list()).plants[0]?.waterDays).toBeLessThan(0);
    expect((await edit('POST', `/plants/${id}/water`, undefined, U2)).status).toBe(204);
    let p = (await list()).plants[0]!;
    expect([p.lastWateredBy, p.waterDays]).toEqual(['Tom', 2]);
    host.advance(60_000);
    await edit('POST', `/plants/${id}/fertilize`);
    p = (await list()).plants[0]!;
    expect([p.lastFertilizedBy, p.fertDays]).toEqual(['Mia', 30]);
    const hist = (await view(`/plants/${id}/history`)).body as Array<{ kind: string; by: string | null }>;
    expect(hist.map((h) => h.kind)).toEqual(['fertilize', 'water', 'water']);
    await edit('POST', `/plants/${id}/undo`); // removes the fertilize event
    await edit('POST', `/plants/${id}/undo`); // removes Tom's watering
    p = (await list()).plants[0]!;
    expect([p.lastFertilized, p.lastWateredBy, p.waterDays]).toEqual([null, null, -9]);
  });

  it('fertilize on a never-fertilized plant is 422, unknown plant 404', async () => {
    const { add, edit } = await setup();
    const id = await add({ name: 'Cactus' });
    expect((await edit('POST', `/plants/${id}/fertilize`)).status).toBe(422);
    expect((await edit('POST', '/plants/nope/water')).status).toBe(404);
  });

  it('edit routes are 403 at view level, bad bodies 422, delete 204', async () => {
    const { router, add, edit, list } = await setup();
    const id = await add({ name: 'Ficus' });
    expect((await router.call('POST', '/plants', { level: 'view', body: { name: 'x' } })).status).toBe(403);
    expect((await router.call('POST', `/plants/${id}/water`, { level: 'view' })).status).toBe(403);
    expect((await router.call('DELETE', `/plants/${id}`, { level: 'view' })).status).toBe(403);
    expect((await edit('POST', '/plants', { name: '' })).status).toBe(422);
    expect((await edit('POST', '/plants', { name: 'x', waterEvery: 0 })).status).toBe(422);
    expect((await edit('PATCH', `/plants/${id}`, { name: 'Ficus 2', waterEvery: 3 })).status).toBe(204);
    expect((await list()).plants[0]).toMatchObject({ name: 'Ficus 2', waterEvery: 3 });
    expect((await edit('DELETE', `/plants/${id}`)).status).toBe(204);
    expect((await list()).plants).toEqual([]);
  });

  it('uses the configured household zone for today', async () => {
    const { host, add, list } = await setup();
    host.setNow(new Date('2026-12-12T23:30:00Z'));
    host.setConfig({ timeZone: 'Europe/Berlin' });
    await add({ name: 'P', waterEvery: 1, lastWatered: '2026-12-12' });
    const s = await list();
    expect(s.today).toBe('2026-12-13');
    expect(s.plants[0]?.waterDays).toBe(0);
  });

  it('default config uses the first admin zone, invalid config falls back to it, then UTC', async () => {
    const { host, add, list } = await setup();
    host.setNow(new Date('2026-12-12T23:30:00Z'));
    host.setUsers([
      { id: 'u2', name: 'Tom', handle: 'tom', role: 'member', timeZone: 'Asia/Tokyo' },
      { id: 'u1', name: 'Mia', handle: 'mia', role: 'admin', timeZone: 'Europe/Berlin' },
    ]);
    host.setConfig({ timeZone: '' });
    await add({ name: 'P' });
    expect((await list()).today).toBe('2026-12-13');
    host.setConfig({ timeZone: 'Not/AZone' });
    expect((await list()).today).toBe('2026-12-13');
    host.setUsers([{ id: 'u2', name: 'Tom', handle: 'tom', role: 'member', timeZone: 'Asia/Tokyo' }]);
    expect((await list()).today).toBe('2026-12-12');
  });

  it('provides dated.items for the next watering day', async () => {
    const { host, add } = await setup();
    await add({ name: 'A', waterEvery: 3, lastWatered: '2026-12-11' }); // 12-14
    await add({ name: 'B', waterEvery: 1, lastWatered: '2026-12-01' }); // overdue -> today
    const answer = server.answer?.['dated.items'];
    const items = await answer!({ userId: 'u2', now: NOW }, { from: '2026-12-12T00:00:00Z', to: '2026-12-15T00:00:00Z' }, host);
    expect(items.map((i) => [i.title, i.start.slice(0, 10)])).toEqual([['B', '2026-12-12'], ['A', '2026-12-14']]);
    expect(await answer!({ userId: 'u2', now: NOW }, { from: '2026-12-15T00:00:00Z', to: '2026-12-20T00:00:00Z' }, host)).toEqual([]);
  });
});

describe('review fixes', () => {
  it('dated.items starts at local midnight of the requesting user, including the first day of the range', async () => {
    const { host, add } = await setup();
    await add({ name: 'A', waterEvery: 3, lastWatered: '2026-12-11' }); // due 2026-12-14
    const answer = server.answer!['dated.items']!;
    host.setUsers([
      { id: 'ny', name: 'N', handle: 'n', timeZone: 'America/New_York' },
      { id: 'be', name: 'B', handle: 'b', timeZone: 'Europe/Berlin' },
    ]);
    const ny = await answer({ userId: 'ny', now: NOW }, { from: '2026-12-14T05:00:00Z', to: '2026-12-15T05:00:00Z' }, host);
    expect(ny.map((i) => i.start)).toEqual(['2026-12-14T05:00:00.000Z']);
    const be = await answer({ userId: 'be', now: NOW }, { from: '2026-12-13T23:00:00Z', to: '2026-12-14T23:00:00Z' }, host);
    expect(be.map((i) => i.start)).toEqual(['2026-12-13T23:00:00.000Z']);
    expect(await answer({ userId: 'be', now: NOW }, { from: '2026-12-14T00:00:00Z', to: '2026-12-14T23:00:00Z' }, host)).toEqual([]);
  });

  it('rejects an impossible lastWatered date', async () => {
    const { edit } = await setup();
    expect((await edit('POST', '/plants', { name: 'X', lastWatered: '2026-13-01' })).status).toBe(422);
    expect((await edit('POST', '/plants', { name: 'X', lastWatered: '2026-02-30' })).status).toBe(422);
  });

  it('ignores a repeat of the same kind within a minute', async () => {
    const { host, add, edit, view } = await setup();
    const id = await add({ name: 'F', fertEvery: 10 });
    await edit('POST', `/plants/${id}/water`);
    host.advance(30_000);
    expect((await edit('POST', `/plants/${id}/water`)).status).toBe(204);
    await edit('POST', `/plants/${id}/fertilize`);
    host.advance(61_000);
    await edit('POST', `/plants/${id}/water`);
    const hist = (await view(`/plants/${id}/history`)).body as Array<{ kind: string }>;
    expect(hist.map((h) => h.kind)).toEqual(['water', 'fertilize', 'water']);
  });

  it('caps plants at 200 and prunes history to 100 events per plant', async () => {
    const { host, add, edit, view } = await setup();
    const id = await add({ name: 'P' });
    for (let i = 0; i < 110; i++) {
      host.advance(61_000);
      await edit('POST', `/plants/${id}/water`);
    }
    expect(((await view(`/plants/${id}/history`)).body as unknown[]).length).toBe(50);
    expect(host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_plants_events')?.n).toBe(100);
    for (let i = 1; i < 200; i++) host.store.db.run("INSERT INTO m_plants_plants VALUES (?, 'x', '', 7, 0, '', '2026-12-12T00:00:00Z')", [`x${i}`]);
    expect((await edit('POST', '/plants', { name: 'one too many' })).status).toBe(422);
  });
});

describe('daily reminder', () => {
  const run = (host: Awaited<ReturnType<typeof setup>>['host']) => server.jobs!['refresh']!({ host, instance: null, signal: new AbortController().signal });

  it('notifies once per day from 08:00 and not when nothing is due', async () => {
    const { host, add } = await setup();
    await run(host);
    expect(host.notified).toHaveLength(0);
    await add({ name: 'Thirsty', waterEvery: 1, lastWatered: '2026-12-01' });
    host.setNow(new Date('2026-12-12T06:00:00Z'));
    await run(host);
    expect(host.notified).toHaveLength(0);
    host.setNow(NOW);
    await run(host);
    await run(host);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ dedupeKey: 'plants:water:2026-12-12', body: 'Thirsty' });
    host.advance(86_400_000);
    await run(host);
    expect(host.notified).toHaveLength(2);
  });
});
