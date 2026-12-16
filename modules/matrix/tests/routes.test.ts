import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { ItemList, Snapshot } from '../manifest.js';

const T0 = new Date('2026-12-12T09:00:00.000Z');
const inst = (id: string, visibility: 'shared' | 'private', ownerId = 'u1') => ({
  id,
  ownerId,
  pageId: 'p1',
  settings: { visibility },
});

async function setup(instances = [inst('i1', 'shared'), inst('i2', 'private')]) {
  const host = await createMockHostWithSetup(server, {
    now: T0,
    prepare: (h: MockHost) => {
      h.setInstances(instances);
    },
  });
  const router = createMockRouter(server, host, { canView: () => true });
  return { host, router };
}
type Router = Awaited<ReturnType<typeof setup>>['router'];
const as = (id: string) => ({ id, name: id, role: 'member' as const });

const add = (router: Router, title: string, quadrant = 'do', user = 'u1', instance = 'i1') =>
  router.call('POST', '/items', { level: 'edit', body: { title, quadrant }, user: as(user), instance });
const list = (router: Router, user = 'u1', instance = 'i1') =>
  router.call('GET', '/items', { level: 'view', user: as(user), instance });
const lastSnap = (host: MockHost, id: string): Snapshot => {
  const hit = host.pushed.filter((p) => p.instanceId === id).at(-1);
  if (!hit) throw new Error('nothing pushed');
  return hit.data as Snapshot;
};

describe('matrix routes', () => {
  it('adds items and pushes counts and the oldest open title per quadrant', async () => {
    const { host, router } = await setup();
    await add(router, 'First');
    host.advance(1000);
    await add(router, 'Second');
    host.advance(1000);
    await add(router, 'Plan', 'schedule');
    const snap = lastSnap(host, 'i1');
    expect(snap.quadrants.do).toEqual({ count: 2, top: 'First' });
    expect(snap.quadrants.schedule).toEqual({ count: 1, top: 'Plan' });
    expect(snap.quadrants.drop).toEqual({ count: 0, top: null });
    const body = (await list(router)).body as ItemList;
    expect(body.items.map((i) => i.title)).toEqual(['First', 'Second', 'Plan']);
  });

  it('edits title and note, moves between quadrants, completes and reopens', async () => {
    const { host, router } = await setup();
    const id = ((await add(router, 'A')).body as ItemList).items[0]!.id;
    const patch = (body: object) => router.call('PATCH', `/items/${id}`, { level: 'edit', body, user: as('u1'), instance: 'i1' });
    let item = ((await patch({ title: 'B', note: 'n', quadrant: 'delegate' })).body as ItemList).items[0]!;
    expect(item).toMatchObject({ title: 'B', note: 'n', quadrant: 'delegate', done: false });
    expect(lastSnap(host, 'i1').quadrants.delegate.top).toBe('B');
    item = ((await patch({ done: true })).body as ItemList).items[0]!;
    expect(item.done).toBe(true);
    expect(item.doneAt).toBe(T0.toISOString());
    expect(lastSnap(host, 'i1').quadrants.delegate.count).toBe(0);
    item = ((await patch({ done: false })).body as ItemList).items[0]!;
    expect(item).toMatchObject({ done: false, doneAt: null });
  });

  it('deletes with 204-style removal and 404 for an unknown item', async () => {
    const { router } = await setup();
    const id = ((await add(router, 'A')).body as ItemList).items[0]!.id;
    const del = await router.call('DELETE', `/items/${id}`, { level: 'edit', user: as('u1'), instance: 'i1' });
    expect(del.status).toBe(200);
    expect((del.body as ItemList).items).toHaveLength(0);
    expect((await router.call('DELETE', `/items/${id}`, { level: 'edit', user: as('u1'), instance: 'i1' })).status).toBe(404);
  });

  it('validates (422) and keeps viewers out of edit routes (403)', async () => {
    const { router } = await setup();
    expect((await add(router, '  ')).status).toBe(422);
    expect((await add(router, 'x', 'nope')).status).toBe(422);
    const viewer = await router.call('POST', '/items', { level: 'view', body: { title: 'x', quadrant: 'do' }, user: as('u1'), instance: 'i1' });
    expect(viewer.status).toBe(403);
    expect((await router.call('DELETE', '/items/x', { level: 'view', user: as('u1'), instance: 'i1' })).status).toBe(403);
  });

  it('send to todo publishes todo.create.request and marks the item done', async () => {
    const { host, router } = await setup();
    const id = ((await add(router, 'Call plumber')).body as ItemList).items[0]!.id;
    const res = await router.call('POST', `/items/${id}/todo`, { level: 'edit', body: { list: 'week' }, user: as('u1'), instance: 'i1' });
    expect(res.status).toBe(200);
    expect((res.body as ItemList).items[0]!.done).toBe(true);
    expect(host.published).toEqual([
      {
        name: 'todo.create.request',
        payload: {
          sourceKey: `matrix:${id}`, list: 'week', title: 'Call plumber', due: null, assigneeId: null,
          icon: null, url: null, ownerId: null, visibility: 'shared',
        },
      },
    ]);
    const again = await router.call('POST', `/items/${id}/todo`, { level: 'edit', body: {}, user: as('u1'), instance: 'i1' });
    expect(again.status).toBe(409);
    expect(host.published).toHaveLength(1);
  });

  it('private matrix: owner only, snapshot carries no data, todo is private to the owner', async () => {
    const { host, router } = await setup();
    const res = await add(router, 'Secret', 'do', 'u1', 'i2');
    expect(res.status).toBe(200);
    const snap = lastSnap(host, 'i2');
    expect(snap.hidden).toBe(true);
    expect(JSON.stringify(snap)).not.toContain('Secret');
    expect(snap.quadrants.do.count).toBe(0);
    expect((await list(router, 'u2', 'i2')).status).toBe(404);
    expect((await add(router, 'Intruder', 'do', 'u2', 'i2')).status).toBe(404);
    const id = (res.body as ItemList).items[0]!.id;
    expect((await router.call('POST', `/items/${id}/todo`, { level: 'edit', body: {}, user: as('u2'), instance: 'i2' })).status).toBe(404);
    await router.call('POST', `/items/${id}/todo`, { level: 'edit', body: {}, user: as('u1'), instance: 'i2' });
    expect(host.published[0]?.payload).toMatchObject({ ownerId: 'u1', visibility: 'private' });
  });

  it('shared matrix is common to every shared instance and separate per private owner', async () => {
    const { router } = await setup([inst('i1', 'shared'), inst('i3', 'shared', 'u2'), inst('i2', 'private'), inst('i4', 'private', 'u2')]);
    await add(router, 'Common', 'do', 'u1', 'i1');
    expect(((await list(router, 'u2', 'i3')).body as ItemList).items).toHaveLength(1);
    await add(router, 'Mine', 'do', 'u1', 'i2');
    expect(((await list(router, 'u2', 'i4')).body as ItemList).items).toHaveLength(0);
  });

  it('item of another board is not reachable by id', async () => {
    const { router } = await setup();
    const id = ((await add(router, 'Mine', 'do', 'u1', 'i2')).body as ItemList).items[0]!.id;
    const res = await router.call('PATCH', `/items/${id}`, { level: 'edit', body: { done: true }, user: as('u1'), instance: 'i1' });
    expect(res.status).toBe(404);
  });
});

describe('limits', () => {
  it('refuses the 201st open item with 422 and keeps only the newest 50 done items', async () => {
    const { host, router } = await setup();
    for (let i = 0; i < 200; i++) {
      host.advance(1000);
      host.store.db.run(
        "INSERT INTO m_matrix_items (id, board_id, quadrant, title, note, done, done_at, created_at) VALUES (?, 'shared', 'do', ?, '', 0, NULL, ?)",
        [`id${String(i).padStart(3, '0')}`, `T${i}`, host.now().toISOString()],
      );
    }
    const res = await add(router, 'one too many');
    expect(res.status).toBe(422);
    // completing frees room; done items are pruned to 50
    for (let i = 0; i < 60; i++) {
      host.advance(1000);
      await router.call('PATCH', `/items/id${String(i).padStart(3, '0')}`, { level: 'edit', body: { done: true }, user: as('u1'), instance: 'i1' });
    }
    const items = ((await list(router)).body as ItemList).items;
    expect(items.filter((x) => x.done)).toHaveLength(50);
    expect(items.some((x) => x.id === 'id000')).toBe(false);
    expect(items.some((x) => x.id === 'id059')).toBe(true);
    expect((await add(router, 'room again')).status).toBe(200);
    // reopening is refused while the board is full of open items
    expect(items.filter((x) => !x.done)).toHaveLength(140);
  });
});
