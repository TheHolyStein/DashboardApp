import { describe, expect, it } from 'vitest';
import server from '../server/index.js';
import { as, items, setup } from './helpers.js';

const add = (router: Awaited<ReturnType<typeof setup>>['router'], body: object, user = 'u1') => router.call('POST', '/items', { ...as(user), body });

describe('pantry routes', () => {
  it('adds, lists with authorship, edits and deletes', async () => {
    const { router } = await setup();
    const { body } = await add(router, { name: 'Flour', qty: 500, unit: 'g' });
    const id = (body as { id: string }).id;
    let v = await items(router);
    expect(v.items).toMatchObject([{ id, name: 'Flour', qty: 500, unit: 'g', category: 'pantry', updatedBy: 'u1', expired: false }]);
    expect((await router.call('PATCH', `/items/${id}`, { ...as('u2'), body: { qty: 250, bestBefore: '2026-11-01' } })).status).toBe(204);
    v = await items(router);
    expect(v.items[0]).toMatchObject({ qty: 250, bestBefore: '2026-11-01', expired: true, updatedBy: 'u2' });
    expect((await router.call('PATCH', '/items/nope', { ...as('u1'), body: { qty: 1 } })).status).toBe(404);
    expect((await router.call('DELETE', `/items/${id}`, as('u1'))).status).toBe(204);
    expect((await items(router)).items).toEqual([]);
  });

  it('+/- adjusts and never goes below zero', async () => {
    const { router } = await setup();
    const id = ((await add(router, { name: 'Eggs', qty: 2 })).body as { id: string }).id;
    await router.call('POST', `/items/${id}/adjust`, { ...as('u1'), body: { delta: 1 } });
    expect((await items(router)).items[0]!.qty).toBe(3);
    await router.call('POST', `/items/${id}/adjust`, { ...as('u1'), body: { delta: -10 } });
    expect((await items(router)).items[0]!.qty).toBe(0);
    expect((await router.call('POST', '/items/nope/adjust', { ...as('u1'), body: { delta: 1 } })).status).toBe(404);
  });

  it('a view-level member can read but not write', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/items', { ...as('u2', 'view'), body: { name: 'x' } })).status).toBe(403);
    expect((await router.call('GET', '/items', as('u2', 'view'))).status).toBe(200);
  });
});

describe('merging', () => {
  it('adds quantities of the same name and compatible unit (g + kg)', async () => {
    const { router } = await setup();
    await add(router, { name: 'Flour', qty: 500, unit: 'g' });
    await add(router, { name: 'flour', qty: 1, unit: 'kg' }, 'u2');
    const v = await items(router);
    expect(v.items).toHaveLength(1);
    expect(v.items[0]).toMatchObject({ qty: 1500, unit: 'g', updatedBy: 'u2' });
  });

  it('keeps incompatible units side by side and the earlier best-before date', async () => {
    const { router } = await setup();
    await add(router, { name: 'Milk', qty: 1, unit: 'l', bestBefore: '2026-12-01' });
    await add(router, { name: 'Milk', qty: 2, unit: 'piece' });
    await add(router, { name: 'Milk', qty: 1, unit: 'l', bestBefore: '2026-11-25' });
    const v = await items(router);
    expect(v.items).toHaveLength(2);
    expect(v.items.find((i) => i.unit === 'l')).toMatchObject({ qty: 2, bestBefore: '2026-11-25' });
  });

  it('an unquantified entry takes the quantity of a quantified add, and the reverse changes nothing', async () => {
    const { router } = await setup();
    await add(router, { name: 'Salt' });
    await add(router, { name: 'Salt', qty: 1, unit: 'kg' });
    expect((await items(router)).items).toMatchObject([{ name: 'Salt', qty: 1, unit: 'kg' }]);
    await add(router, { name: 'Salt' });
    expect((await items(router)).items).toMatchObject([{ qty: 1, unit: 'kg' }]);
  });
});

describe('pantry.stock and bulk add', () => {
  it('answers normalized names with qty and unit', async () => {
    const { host, router } = await setup();
    await add(router, { name: 'Tomatoes', qty: 4 });
    await add(router, { name: 'Salt' });
    const answer = server.answer!['pantry.stock']!;
    const out = await answer({ userId: 'u1', now: host.now() }, {}, host);
    expect(out).toHaveLength(2);
    expect(out).toEqual(expect.arrayContaining([
      { name: 'salt', qty: null, unit: null },
      { name: 'tomato', qty: 4, unit: null },
    ]));
  });

  it('POST /items/bulk merges items in one go, records the author, announces the change; needs edit', async () => {
    const { host, router } = await setup();
    await add(router, { name: 'Rice', qty: 500, unit: 'g' });
    const call = (level: 'view' | 'edit', body: unknown) =>
      router.call('POST', '/items/bulk', { level, user: { id: 'u2', name: 'u2' }, body });
    expect((await call('view', { items: [{ name: 'x' }] })).status).toBe(403);
    expect((await call('edit', { items: [{ name: '  ' }] })).status).toBe(422);
    const res = await call('edit', { items: [{ name: 'rice', qty: 1, unit: 'kg' }, { name: 'Pasta', qty: 2 }] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ count: 2 });
    const v = await items(router);
    expect(v.items.map((i) => [i.name, i.qty, i.unit, i.updatedBy])).toEqual([
      ['Pasta', 2, null, 'u2'],
      ['Rice', 1500, 'g', 'u2'],
    ]);
    expect(host.published.some((p) => p.name === 'query.changed' && (p.payload as { name: string }).name === 'pantry.stock')).toBe(true);
  });

  it('the snapshot carries only rev and counts', async () => {
    const { host, router } = await setup();
    await add(router, { name: 'Milk', qty: 1, unit: 'l', bestBefore: '2026-11-01' });
    await add(router, { name: 'Rice' });
    const last = host.pushed.at(-1)!.data as Record<string, unknown>;
    expect(Object.keys(last).sort()).toEqual(['count', 'expired', 'rev']);
    expect(last).toMatchObject({ count: 2, expired: 1 });
  });
});
