import { describe, expect, it } from 'vitest';
import { guessCategory } from '@dash/module-kit/food';
import { as, addRecipe, setup, type Recipe } from './helpers.js';

describe('recipes', () => {
  it('fills missing parsed fields from the raw line', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    const [flour, salt, garlic] = r.ingredients;
    expect(flour).toMatchObject({ qty: 200, unit: 'g', raw: '200 g Mehl', category: guessCategory('Mehl') });
    expect(salt).toMatchObject({ qty: null, qtyMax: null });
    expect(garlic).toMatchObject({ qty: 2, qtyMax: 3, unit: 'clove' });
  });

  it('keeps explicit parsed fields', async () => {
    const { router } = await setup();
    const r = await addRecipe(router, { ingredients: [{ raw: 'x', qty: 5, unit: 'ml', name: 'Milk', category: 'dairy' }] });
    expect(r.ingredients[0]).toMatchObject({ qty: 5, unit: 'ml', name: 'Milk', category: 'dairy' });
  });

  it('validates the input', async () => {
    const { router } = await setup();
    for (const body of [{ title: '' }, { servings: 0 }, { servings: 51 }, { title: 'x'.repeat(201) }]) {
      const res = await router.call('POST', '/recipes', { ...as(), body: { title: 'T', servings: 2, ingredients: [], steps: [], tagIds: [], ...body } });
      expect(res.status).toBe(422);
    }
    expect((await router.call('POST', '/recipes', { ...as('u1', 'view'), body: { title: 'T', servings: 2, ingredients: [], steps: [], tagIds: [] } })).status).toBe(403);
  });

  it('rejects unknown tag ids', async () => {
    const { router } = await setup();
    const res = await router.call('POST', '/recipes', { ...as(), body: { title: 'T', servings: 2, ingredients: [], steps: [], tagIds: ['nope'] } });
    expect(res.status).toBe(422);
  });

  it('filters by text and tags, and returns cards', async () => {
    const { router } = await setup();
    const tag = (await router.call('POST', '/tags', { ...as(), body: { name: 'Quick' } })).body as { id: string };
    const a = await addRecipe(router, { title: 'Apple pie', tagIds: [tag.id], prepMin: 10 });
    await addRecipe(router, { title: 'Bread' });
    const cards = async (query: Record<string, string>) =>
      ((await router.call('GET', '/recipes', { ...as('u1', 'view'), query })).body as Array<{ id: string; title: string }>);
    expect((await cards({})).map((c) => c.title)).toEqual(['Apple pie', 'Bread']);
    expect((await cards({ tags: tag.id })).map((c) => c.id)).toEqual([a.id]);
    expect((await cards({ q: 'brea' })).map((c) => c.title)).toEqual(['Bread']);
    expect((await cards({ q: '%' }))).toEqual([]);
    expect((await cards({}))[0]).toEqual({ id: a.id, title: 'Apple pie', imageUrl: null, prepMin: 10, cookMin: null, tagIds: [tag.id], servings: 2 });
  });

  it('updates with a version and answers a conflict with the current recipe', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    const put = (version: number, title: string) =>
      router.call('PUT', `/recipes/${r.id}`, { ...as('u2'), body: { title, servings: 4, ingredients: [{ raw: '1 l milk' }], steps: [], tagIds: [], version } });
    const ok = await put(r.version, 'Crepes');
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ title: 'Crepes', version: r.version + 1, servings: 4 });
    const stale = await put(r.version, 'Other');
    expect(stale.status).toBe(409);
    expect(JSON.stringify(stale.body)).toContain('Crepes');
    const got = (await router.call('GET', `/recipes/${r.id}`, as('u1', 'view'))).body as Recipe;
    expect(got.ingredients).toHaveLength(1);
  });

  it('deletes softly and drops future plan entries only', async () => {
    const { router, host } = await setup();
    const r = await addRecipe(router);
    const { addPlan } = await import('./helpers.js');
    await addPlan(router, { recipeId: r.id, date: '2026-12-10' });
    await addPlan(router, { recipeId: r.id, date: '2026-12-12' });
    expect((await router.call('DELETE', `/recipes/${r.id}`, as())).status).toBe(204);
    expect((await router.call('GET', `/recipes/${r.id}`, as('u1', 'view'))).status).toBe(404);
    expect(host.store.db.all<{ date: string }>('SELECT date FROM m_recipes_plan').map((p) => p.date)).toEqual(['2026-12-10']);
    expect((await router.call('DELETE', `/recipes/${r.id}`, as())).status).toBe(204);
  });

  it('serves image blobs as webp and 404s on unknown or malformed names', async () => {
    const { router, host } = await setup();
    await host.store.blob.put('img:abc123', new Uint8Array([1, 2, 3]), 'image/webp');
    const r = await addRecipe(router, { imageBlob: 'img:abc123' });
    expect(r.imageUrl).toBe('/api/m/recipes/image/img:abc123');
    const res = await router.call('GET', '/image/img:abc123', as('u1', 'view'));
    expect(res.status).toBe(200);
    expect((await router.call('GET', '/image/img:missing', as('u1', 'view'))).status).toBe(404);
    expect((await router.call('GET', '/image/..%2Fx', as('u1', 'view'))).status).toBe(404);
  });

  it('publishes query.changed for both queries on every write', async () => {
    const { router, host } = await setup();
    await addRecipe(router);
    expect(host.published).toEqual([
      { name: 'query.changed', payload: { name: 'dated.items', source: 'recipes' } },
      { name: 'query.changed', payload: { name: 'shopping.needs', source: 'recipes' } },
    ]);
  });
});
