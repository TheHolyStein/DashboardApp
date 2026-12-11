import { describe, expect, it } from 'vitest';
import { as, addPlan, addRecipe, setup } from './helpers.js';

describe('plan routes', () => {
  it('adds, lists by local date range, patches and deletes entries', async () => {
    const { router, host } = await setup();
    const r = await addRecipe(router);
    const a = await addPlan(router, { recipeId: r.id, date: '2026-12-14', note: 'guests' });
    await addPlan(router, { recipeId: r.id, date: '2026-12-20', slot: 'lunch' });
    const list = async (from: string, to: string) =>
      (await router.call('GET', '/plan', { ...as('u2', 'view'), query: { from, to } })).body as Array<{ id: string; date: string; recipeTitle: string; createdBy: string; note: string | null }>;
    const week = await list('2026-12-14', '2026-12-20');
    expect(week).toHaveLength(2);
    expect(week[0]).toMatchObject({ id: a.id, date: '2026-12-14', recipeTitle: 'Pancakes', createdBy: 'u1', note: 'guests' });
    expect(await list('2026-12-14', '2026-12-19')).toHaveLength(1);
    const patched = await router.call('PATCH', `/plan/${a.id}`, { ...as(), body: { servings: 6, slot: 'lunch', date: '2026-12-15' } });
    expect(patched.body).toMatchObject({ servings: 6, slot: 'lunch', date: '2026-12-15' });
    expect((await router.call('DELETE', `/plan/${a.id}`, as())).status).toBe(204);
    expect(await list('2026-12-14', '2026-12-20')).toHaveLength(1);
    expect(host.published.length).toBeGreaterThanOrEqual(8);
  });

  it('validates date, slot, servings and recipe', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    const post = (body: Record<string, unknown>) => router.call('POST', '/plan', { ...as(), body: { recipeId: r.id, date: '2026-12-14', slot: 'dinner', servings: 2, ...body } });
    expect((await post({ date: '2026-13-40' })).status).toBe(422);
    expect((await post({ date: '14.12.2026' })).status).toBe(422);
    expect((await post({ slot: 'brunch' })).status).toBe(422);
    expect((await post({ servings: 0 })).status).toBe(422);
    expect((await post({ recipeId: 'nope' })).status).toBe(404);
    expect((await router.call('PATCH', '/plan/nope', { ...as(), body: { servings: 3 } })).status).toBe(404);
    expect((await router.call('POST', '/plan', { ...as('u1', 'view'), body: { recipeId: r.id, date: '2026-12-14', slot: 'dinner', servings: 2 } })).status).toBe(403);
  });
});
