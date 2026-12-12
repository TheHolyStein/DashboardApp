import { describe, expect, it } from 'vitest';
import type { ItemList } from '../manifest.js';
import { add, as, listOf, setup } from './helpers.js';

describe('sub-items', () => {
  it('a child inherits list, visibility and owner from its parent', async () => {
    const { router } = await setup();
    const parent = await add(router, 'u1', { list: 'chores', title: 'Clean', visibility: 'shared' });
    const child = await add(router, 'u2', { list: 'week', title: 'Windows', parentId: parent.id, visibility: 'private' });
    expect(child).toMatchObject({ list: 'chores', visibility: 'shared', ownerId: 'u1', parentId: parent.id });
  });

  it('a grandchild is refused', async () => {
    const { router } = await setup();
    const parent = await add(router, 'u1', { title: 'P' });
    const child = await add(router, 'u1', { title: 'C', parentId: parent.id });
    const res = await router.call('POST', '/items', { ...as('u1'), body: { list: 'week', title: 'G', parentId: child.id } });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect((res.body as { code?: string }).code ?? (res.body as { error?: { code?: string } }).error?.code).toBe('invalid');
  });

  it('a parent carries progress', async () => {
    const { router } = await setup();
    const parent = await add(router, 'u1', { title: 'P' });
    const a = await add(router, 'u1', { title: 'A', parentId: parent.id });
    await add(router, 'u1', { title: 'B', parentId: parent.id });
    await router.call('POST', `/items/${a.id}/done`, { ...as('u1'), body: { version: a.version, done: true } });
    const list = await listOf(router, 'u1');
    expect(list.items.find((i) => i.id === parent.id)?.progress).toEqual({ done: 1, total: 2 });
    expect(list.items.find((i) => i.id === a.id)?.progress).toBeNull();
  });

  it('a child of a private item is not creatable by a stranger', async () => {
    const { router } = await setup();
    const parent = await add(router, 'u1', { title: 'P', visibility: 'private' });
    const res = await router.call('POST', '/items', { ...as('u2'), body: { list: 'week', title: 'C', parentId: parent.id } });
    expect(res.status).toBe(404);
  });

  it('deleting the parent deletes its children; changing its list moves them', async () => {
    const { router } = await setup();
    const parent = await add(router, 'u1', { title: 'P' });
    await add(router, 'u1', { title: 'C', parentId: parent.id });
    const moved = await router.call('PATCH', `/items/${parent.id}`, { ...as('u1'), body: { version: parent.version, list: 'month' } });
    expect((moved.body as ItemList).items.map((i) => i.list)).toEqual(['month', 'month']);
    const cur = (moved.body as ItemList).items.find((i) => i.id === parent.id);
    const del = await router.call('DELETE', `/items/${parent.id}`, { ...as('u1'), query: { version: String(cur?.version) } });
    expect(del.status).toBe(200);
    expect((await listOf(router, 'u1')).items).toEqual([]);
  });

  it('toggle flips done from the current state and returns the item', async () => {
    const { router } = await setup();
    const item = await add(router, 'u1', { title: 'T' });
    const res = await router.call('POST', `/items/${item.id}/toggle`, as('u1'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: item.id, done: true });
    const back = await router.call('POST', `/items/${item.id}/toggle`, as('u1'));
    expect(back.body).toMatchObject({ id: item.id, done: false });
  });

  it('GET /items?list=day returns day items, due at the end of today', async () => {
    const { router } = await setup();
    const item = await add(router, 'u1', { list: 'day', title: 'Today' });
    expect(item.bucket).toBe('today');
    expect((await listOf(router, 'u1', { list: 'day' })).items.map((i) => i.id)).toEqual([item.id]);
  });

  it('sub-items cannot repeat, on create or by patch', async () => {
    const { router } = await setup();
    const parent = await add(router, 'u1', { list: 'chores', title: 'P' });
    const bad = await router.call('POST', '/items', { ...as('u1'), body: { list: 'chores', title: 'C', parentId: parent.id, repeatEvery: 1, repeatUnit: 'week' } });
    expect(bad.status).toBe(422);
    const child = await add(router, 'u1', { title: 'C', parentId: parent.id });
    const patched = await router.call('PATCH', `/items/${child.id}`, { ...as('u1'), body: { version: child.version, repeatEvery: 1, repeatUnit: 'day' } });
    expect(patched.status).toBe(422);
  });

  it('POST /items refuses the shopping list', async () => {
    const { router } = await setup();
    const res = await router.call('POST', '/items', { ...as('u1'), body: { list: 'shopping', title: 'Milk' } });
    expect(res.status).toBe(422);
  });

  it("toggle on another user's private item is not found", async () => {
    const { router } = await setup();
    const item = await add(router, 'u1', { title: 'Secret', visibility: 'private' });
    const res = await router.call('POST', `/items/${item.id}/toggle`, as('u2'));
    expect(res.status).toBe(404);
  });
});
