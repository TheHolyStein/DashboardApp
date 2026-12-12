import { describe, expect, it } from 'vitest';
import server from '../server/index.js';
import { NOW, addPlan, addRecipe, as, setup } from './helpers.js';

type Ans = (ctx: { userId: string; now: Date }, args: { from: string; to: string }, host: unknown) => Promise<Array<Record<string, unknown>>>;
const answer = (name: 'dated.items' | 'shopping.needs'): Ans => server.answer?.[name] as unknown as Ans;
const range = (from: string, to: string) => ({ from, to });

describe('dated.items', () => {
  it('answers one meal per plan entry', async () => {
    const { router, host } = await setup();
    const r = await addRecipe(router);
    const p = await addPlan(router, { recipeId: r.id, date: '2026-12-14' });
    const items = await answer('dated.items')({ userId: 'u1', now: NOW }, range('2026-12-13T18:30:00Z', '2026-12-20T18:30:00Z'), host);
    expect(items).toEqual([
      {
        id: `meal:${p.id}`, kind: 'meal', title: 'dinner: Pancakes', start: '2026-12-14T12:30:00.000Z', end: null, allDay: true,
        icon: 'recipe', color: null, done: null, createdBy: 'u1', creatorLabel: 'Dana',
        href: `?p=recipes&pp.view=recipe&pp.id=${r.id}&pp.plan=${p.id}`, toggleUrl: null,
      },
    ]);
  });

  it('uses the requester time zone: Kolkata Monday evening is in, the next range is out', async () => {
    const { router, host } = await setup();
    const r = await addRecipe(router);
    await addPlan(router, { recipeId: r.id, date: '2026-12-14' });
    const ask = (from: string, to: string, userId = 'u1') => answer('dated.items')({ userId, now: NOW }, range(from, to), host);
    expect(await ask('2026-12-13T18:30:00Z', '2026-12-20T18:30:00Z')).toHaveLength(1);
    expect(await ask('2026-12-14T18:30:00Z', '2026-12-21T18:30:00Z')).toHaveLength(0);
    // The same local day for a UTC user starts at 00:00Z.
    expect(await ask('2026-12-14T00:00:00Z', '2026-12-15T00:00:00Z', 'u2')).toHaveLength(1);
    expect(await ask('2026-12-13T18:30:00Z', '2026-12-14T00:00:00Z', 'u2')).toHaveLength(0);
  });

  it('slot hours', async () => {
    const { router, host } = await setup();
    const r = await addRecipe(router);
    for (const slot of ['breakfast', 'lunch', 'dinner', 'snack']) await addPlan(router, { recipeId: r.id, date: '2026-12-14', slot });
    const items = await answer('dated.items')({ userId: 'u2', now: NOW }, range('2026-12-14T00:00:00Z', '2026-12-15T00:00:00Z'), host);
    expect(items.map((i) => [i.title, i.start])).toEqual([
      ['breakfast: Pancakes', '2026-12-14T08:00:00.000Z'],
      ['lunch: Pancakes', '2026-12-14T12:00:00.000Z'],
      ['snack: Pancakes', '2026-12-14T15:00:00.000Z'],
      ['dinner: Pancakes', '2026-12-14T18:00:00.000Z'],
    ]);
  });
});

describe('shopping.needs', () => {
  it('scales by entry servings over recipe servings; null qty stays null; ranges scale both ends', async () => {
    const { router, host } = await setup();
    const r = await addRecipe(router); // 2 servings
    const p = await addPlan(router, { recipeId: r.id, date: '2026-12-14', servings: 4 });
    const needs = await answer('shopping.needs')({ userId: 'u2', now: NOW }, range('2026-12-14T00:00:00Z', '2026-12-15T00:00:00Z'), host);
    const [flour, salt] = r.ingredients;
    expect(needs).toHaveLength(3);
    expect(needs[0]).toMatchObject({ key: `${p.id}:${flour?.id}`, qty: 400, qtyMax: null, unit: 'g', groupId: p.id, groupTitle: 'Pancakes (Monday, 4 servings)', groupDate: '2026-12-14', createdBy: 'u1' });
    expect(needs[1]).toMatchObject({ key: `${p.id}:${salt?.id}`, qty: null, qtyMax: null });
    expect(needs[2]).toMatchObject({ qty: 4, qtyMax: 6, unit: 'clove' });
  });

  it('respects the requester time zone', async () => {
    const { router, host } = await setup();
    const r = await addRecipe(router);
    await addPlan(router, { recipeId: r.id, date: '2026-12-14' });
    const ask = (from: string, to: string) => answer('shopping.needs')({ userId: 'u1', now: NOW }, range(from, to), host);
    expect(await ask('2026-12-13T18:30:00Z', '2026-12-20T18:30:00Z')).toHaveLength(3);
    expect(await ask('2026-12-14T18:30:00Z', '2026-12-21T18:30:00Z')).toHaveLength(0);
  });
});

describe('leftovers in the answers', () => {
  const wide = range('2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z');
  const link = async (leftovers: unknown) => {
    const { router, host } = await setup();
    const r = await addRecipe(router); // 2 servings
    const p = await addPlan(router, { recipeId: r.id, date: '2026-12-14', servings: 2, leftovers });
    return { router, host, r, p };
  };

  it('dated.items carries leftovers with a leftover: id and "Leftovers: <title>"', async () => {
    const { host, p } = await link([{ day: '2026-12-15', servings: 2 }]);
    const items = await answer('dated.items')({ userId: 'u2', now: NOW }, wide, host);
    expect(items.map((i) => [String(i.id).split(':')[0], i.title, i.start])).toEqual([
      ['meal', 'dinner: Pancakes', '2026-12-14T18:00:00.000Z'],
      ['leftover', 'Leftovers: Pancakes', '2026-12-15T18:00:00.000Z'],
    ]);
    expect(items[0]?.id).toBe(`meal:${p.id}`);
  });

  it('shopping.needs: none for leftovers; the original scales to own + leftover servings', async () => {
    const { host, p } = await link([{ day: '2026-12-15', servings: 2 }, { day: '2026-12-16', servings: 2 }]);
    const needs = await answer('shopping.needs')({ userId: 'u2', now: NOW }, wide, host);
    expect(needs).toHaveLength(3);
    expect(needs.every((n) => n.groupId === p.id)).toBe(true);
    expect(needs[0]).toMatchObject({ qty: 600, groupTitle: 'Pancakes (Monday, 6 servings)' });
    // asking only for the leftover days yields no needs (the cooked meal is not in that range)
    expect(await answer('shopping.needs')({ userId: 'u2', now: NOW }, range('2026-12-15T00:00:00Z', '2026-12-17T00:00:00Z'), host)).toEqual([]);
  });
});

describe('deleting a recipe', () => {
  it('removes its future entries from both answers', async () => {
    const { router, host } = await setup();
    const gone = await addRecipe(router, { title: 'Gone' });
    const kept = await addRecipe(router, { title: 'Kept' });
    await addPlan(router, { recipeId: gone.id, date: '2026-12-14' });
    await addPlan(router, { recipeId: kept.id, date: '2026-12-14' });
    await router.call('DELETE', `/recipes/${gone.id}`, as());
    const wide = range('2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z');
    const dated = await answer('dated.items')({ userId: 'u1', now: NOW }, wide, host);
    expect(dated.map((d) => d.title)).toEqual(['dinner: Kept']);
    const needs = await answer('shopping.needs')({ userId: 'u1', now: NOW }, wide, host);
    expect(needs.every((n) => String(n.groupTitle).startsWith('Kept'))).toBe(true);
  });
});
