import { createMockHostWithSetup, createMockRouter, type MockHost, type MockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';

export const NOW = new Date('2026-12-11T09:00:00Z'); // a Friday
export const USERS = [
  { id: 'u1', name: 'Dana', handle: 'dana', role: 'admin' as const, timeZone: 'Asia/Kolkata' },
  { id: 'u2', name: 'Eli', handle: 'eli', role: 'member' as const, timeZone: 'UTC' },
];

export async function setup(): Promise<{ host: MockHost; router: MockRouter }> {
  const host = await createMockHostWithSetup(server, { now: NOW, prepare: (h) => h.setUsers(USERS) });
  return { host, router: createMockRouter(server, host) };
}

export const as = (userId = 'u1', level: 'view' | 'edit' = 'edit') => ({ level, user: { id: userId, name: userId } });

export interface Recipe {
  id: string;
  title: string;
  version: number;
  servings: number;
  imageUrl: string | null;
  tagIds: string[];
  ingredients: Array<{ id: string; raw: string; qty: number | null; qtyMax: number | null; unit: string | null; name: string; category: string }>;
  steps: Array<{ text: string; section: string | null }>;
}

export async function addRecipe(router: MockRouter, body: Record<string, unknown> = {}): Promise<Recipe> {
  const res = await router.call('POST', '/recipes', {
    ...as(),
    body: { title: 'Pancakes', servings: 2, ingredients: [{ raw: '200 g Mehl' }, { raw: 'salt to taste' }, { raw: '2-3 cloves garlic' }], steps: [{ text: 'Mix.' }], tagIds: [], ...body },
  });
  if (res.status !== 200) throw new Error(`create failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as Recipe;
}

export async function addPlan(router: MockRouter, body: Record<string, unknown>): Promise<{ id: string }> {
  const res = await router.call('POST', '/plan', { ...as(), body: { servings: 2, slot: 'dinner', ...body } });
  if (res.status !== 200) throw new Error(`plan failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string };
}
