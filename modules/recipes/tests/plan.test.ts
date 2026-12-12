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

describe('leftovers', () => {
  type Entry = { id: string; date: string; leftoverOf: string | null; leftovers: Array<{ id: string; day: string; servings: number; slot: string }> };
  const week = async (router: Awaited<ReturnType<typeof setup>>['router']) =>
    (await router.call('GET', '/plan', { ...as('u2', 'view'), query: { from: '2026-12-01', to: '2026-12-31' } })).body as Entry[];
  const post = (router: Awaited<ReturnType<typeof setup>>['router'], recipeId: string, leftovers: unknown) =>
    router.call('POST', '/plan', { ...as(), body: { recipeId, date: '2026-12-14', slot: 'dinner', servings: 2, leftovers } });

  it('creates linked entries (slot defaults to the original) and lists them on the original', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    const res = await post(router, r.id, [{ day: '2026-12-15', servings: 2 }, { day: '2026-12-16', servings: 1, slot: 'lunch' }]);
    expect(res.status).toBe(200);
    const all = await week(router);
    expect(all).toHaveLength(3);
    const orig = all.find((e) => e.leftoverOf === null) as Entry;
    expect(orig.leftovers).toMatchObject([{ day: '2026-12-15', servings: 2, slot: 'dinner' }, { day: '2026-12-16', servings: 1, slot: 'lunch' }]);
    expect(all.filter((e) => e.leftoverOf === orig.id)).toHaveLength(2);
  });

  it('validates: after the day, within 7 days, at most 3, one per day, not on leftovers', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    expect((await post(router, r.id, [{ day: '2026-12-14', servings: 1 }])).status).toBe(422);
    expect((await post(router, r.id, [{ day: '2026-12-13', servings: 1 }])).status).toBe(422);
    expect((await post(router, r.id, [{ day: '2026-12-22', servings: 1 }])).status).toBe(422);
    expect((await post(router, r.id, [{ day: '2026-12-21', servings: 1 }])).status).toBe(200);
    expect((await post(router, r.id, [{ day: '2026-12-15', servings: 1 }, { day: '2026-12-15', servings: 1 }])).status).toBe(422);
    const four = ['15', '16', '17', '18'].map((d) => ({ day: `2026-12-${d}`, servings: 1 }));
    expect((await post(router, r.id, four)).status).toBe(422);
    expect((await post(router, r.id, four.slice(0, 3))).status).toBe(200);
    const left = (await week(router)).find((e) => e.leftoverOf !== null) as Entry;
    expect((await router.call('PATCH', `/plan/${left.id}`, { ...as(), body: { leftovers: [] } })).status).toBe(422);
  });

  it('moving a meal shifts its leftovers by the same number of days, and they stay valid', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    const { body } = await post(router, r.id, [{ day: '2026-12-15', servings: 2 }, { day: '2026-12-21', servings: 1 }]);
    const id = (body as { id: string }).id;
    expect((await router.call('PATCH', `/plan/${id}`, { ...as(), body: { date: '2026-12-20' } })).status).toBe(200);
    const orig = (await week(router)).find((e) => e.id === id) as Entry;
    expect(orig.date).toBe('2026-12-20');
    expect(orig.leftovers.map((l) => l.day)).toEqual(['2026-12-21', '2026-12-27']);
    await router.call('PATCH', `/plan/${id}`, { ...as(), body: { date: '2026-12-10' } });
    expect(((await week(router)).find((e) => e.id === id) as Entry).leftovers.map((l) => l.day)).toEqual(['2026-12-11', '2026-12-17']);
  });

  it('moving a meal together with a new leftover set does not shift the new set', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    const { body } = await post(router, r.id, [{ day: '2026-12-15', servings: 2 }]);
    const id = (body as { id: string }).id;
    await router.call('PATCH', `/plan/${id}`, { ...as(), body: { date: '2026-12-20', leftovers: [{ day: '2026-12-22', servings: 1 }] } });
    expect(((await week(router)).find((e) => e.id === id) as Entry).leftovers.map((l) => l.day)).toEqual(['2026-12-22']);
  });

  it('a leftover entry\'s own date is checked against its original (422), including a duplicate day', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    await post(router, r.id, [{ day: '2026-12-15', servings: 2 }, { day: '2026-12-16', servings: 1 }]);
    const all = await week(router);
    const [a, b] = all.filter((e): e is Entry => e.leftoverOf !== null);
    const patch = (id: string, date: string) => router.call('PATCH', `/plan/${id}`, { ...as(), body: { date } });
    expect((await patch(a!.id, '2026-12-14')).status).toBe(422);
    expect((await patch(a!.id, '2026-12-13')).status).toBe(422);
    expect((await patch(a!.id, '2026-12-22')).status).toBe(422);
    expect((await patch(a!.id, b!.date)).status).toBe(422);
    expect((await patch(a!.id, '2026-12-21')).status).toBe(200);
  });

  it('patch replaces the set, moving keeps it, deleting the original deletes the leftovers', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    const { body } = await post(router, r.id, [{ day: '2026-12-15', servings: 2 }]);
    const id = (body as { id: string }).id;
    await router.call('PATCH', `/plan/${id}`, { ...as(), body: { date: '2026-12-13' } });
    expect((await week(router)).filter((e) => e.leftoverOf === id)).toHaveLength(1);
    const res = await router.call('PATCH', `/plan/${id}`, { ...as(), body: { leftovers: [{ day: '2026-12-14', servings: 1 }, { day: '2026-12-16', servings: 3 }] } });
    expect((res.body as Entry).leftovers.map((l) => l.day)).toEqual(['2026-12-14', '2026-12-16']);
    expect((await router.call('PATCH', `/plan/${id}`, { ...as(), body: { leftovers: [{ day: '2026-12-12', servings: 1 }] } })).status).toBe(422);
    expect((await week(router)).filter((e) => e.leftoverOf === id)).toHaveLength(2);
    await router.call('DELETE', `/plan/${id}`, as());
    expect(await week(router)).toHaveLength(0);
  });

  it('deleting one leftover keeps the original', async () => {
    const { router } = await setup();
    const r = await addRecipe(router);
    await post(router, r.id, [{ day: '2026-12-15', servings: 2 }]);
    const left = (await week(router)).find((e) => e.leftoverOf !== null) as Entry;
    await router.call('DELETE', `/plan/${left.id}`, as());
    const rest = await week(router);
    expect(rest).toHaveLength(1);
    expect(rest[0]?.leftovers).toEqual([]);
  });
});
