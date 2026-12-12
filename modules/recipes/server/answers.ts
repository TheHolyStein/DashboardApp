import type { HostServices, QueryArgs, QueryCtx, QueryResult } from '@dash/contract';
import { scale } from '@dash/module-kit/food';
import { cookedServings, localDateOf, localToUtc, planBetween, SLOT_HOUR, weekdayOf, type PlanEntry } from './plan.js';

type User = Awaited<ReturnType<HostServices['users']>>[number];

/** The plan entries whose local day (in the requester's zone) overlaps the half-open range, with that user list. */
async function entriesFor(host: HostServices, ctx: QueryCtx, args: QueryArgs<'dated.items'>): Promise<{ entries: PlanEntry[]; zone: string; users: User[] }> {
  const users = await host.users();
  const zone = users.find((u) => u.id === ctx.userId)?.timeZone ?? 'UTC';
  const from = Date.parse(args.from);
  const to = Date.parse(args.to);
  if (Number.isNaN(from) || Number.isNaN(to) || to <= from) return { entries: [], zone, users };
  // A day [D0, D1) overlaps [from, to) exactly when its date lies between the day of `from` and the day of `to - 1ms`.
  return { entries: planBetween(host.store.db, localDateOf(from, zone), localDateOf(to - 1, zone)), zone, users };
}

export async function datedItems(host: HostServices, ctx: QueryCtx, args: QueryArgs<'dated.items'>): Promise<Array<QueryResult<'dated.items'>>> {
  const { entries, zone, users } = await entriesFor(host, ctx, args);
  return entries
    .map((e): QueryResult<'dated.items'> => ({
      // Leftovers are told apart by the `leftover:` id prefix (the shared DatedItem shape has no spare field).
      id: `${e.leftoverOf ? 'leftover' : 'meal'}:${e.id}`,
      kind: 'meal',
      title: e.leftoverOf ? `Leftovers: ${e.recipeTitle}` : `${e.slot}: ${e.recipeTitle}`,
      start: new Date(localToUtc(e.date, SLOT_HOUR[e.slot], zone)).toISOString(),
      end: null,
      allDay: true,
      icon: 'recipe',
      color: null,
      done: null,
      createdBy: e.createdBy,
      creatorLabel: users.find((u) => u.id === e.createdBy)?.name ?? null,
      href: `?p=recipes&pp.view=recipe&pp.id=${e.recipeId}&pp.plan=${e.id}`,
      toggleUrl: null,
    }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

interface IngredientRow {
  id: string; recipe_id: string; qty: number | null; qty_max: number | null; unit: string | null; name: string; category: string;
}

export async function shoppingNeeds(host: HostServices, ctx: QueryCtx, args: QueryArgs<'shopping.needs'>): Promise<Array<QueryResult<'shopping.needs'>>> {
  const { entries } = await entriesFor(host, ctx, args);
  if (entries.length === 0) return [];
  const db = host.store.db;
  const servingsOf = new Map(db.all<{ id: string; servings: number }>('SELECT id, servings FROM m_recipes_recipes').map((r) => [r.id, r.servings]));
  const ingredients = new Map<string, IngredientRow[]>();
  for (const i of db.all<IngredientRow>('SELECT id, recipe_id, qty, qty_max, unit, name, category FROM m_recipes_ingredients ORDER BY recipe_id, pos')) {
    ingredients.set(i.recipe_id, [...(ingredients.get(i.recipe_id) ?? []), i]);
  }
  return entries.filter((e) => e.leftoverOf === null).flatMap((e) => {
    // The meal is cooked once for its own servings plus every leftover serving.
    const cooked = cookedServings(db, e.id, e.servings);
    const factor = cooked / (servingsOf.get(e.recipeId) ?? cooked);
    const groupTitle = `${e.recipeTitle} (${weekdayOf(e.date)}, ${cooked} servings)`;
    return (ingredients.get(e.recipeId) ?? []).map((i) => ({
      key: `${e.id}:${i.id}`,
      name: i.name,
      qty: scale(i.qty, factor),
      qtyMax: scale(i.qty_max, factor),
      unit: i.unit,
      category: i.category,
      groupId: e.id,
      groupTitle,
      groupDate: e.date,
      createdBy: e.createdBy,
    }));
  });
}
