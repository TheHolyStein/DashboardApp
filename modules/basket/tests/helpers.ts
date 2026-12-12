import { applyMigrations, createMockHost, createMockRouter, type MockHost, type MockRouter } from '@dash/module-kit/testing';
import type { QueryResult } from '@dash/contract';
import server from '../server/index.js';
import manifest from '../manifest.js';
import type { BasketView } from '../server/snapshot.js';

export const NOW = new Date('2026-11-18T09:00:00Z'); // a Wednesday
export type Need = QueryResult<'shopping.needs'>;

export const need = (over: Partial<Need> & Pick<Need, 'key' | 'name'>): Need => ({
  qty: null,
  qtyMax: null,
  unit: null,
  category: null,
  groupId: 'p1',
  groupTitle: 'Lasagne',
  groupDate: '2026-11-19',
  createdBy: 'u1',
  ...over,
});

export type Stock = QueryResult<'pantry.stock'>;
/** The pantry as the mock provider answers it: `grantedTo` stands in for the grant rule (everyone else gets nothing). */
export interface PantryMock {
  list: Stock[];
  fail: boolean;
  grantedTo: string[];
}

export async function setup(
  initial: Need[] = [],
): Promise<{ host: MockHost; router: MockRouter; needs: { list: Need[]; fail: boolean }; pantry: PantryMock }> {
  const needs = { list: initial, fail: false };
  const pantry: PantryMock = { list: [], fail: false, grantedTo: ['u1', 'u2'] };
  const host = createMockHost(manifest, {
    now: NOW,
    providers: {
      'shopping.needs': () => (needs.fail ? Promise.reject(new Error('recipes down')) : Promise.resolve(needs.list)),
      'pantry.stock': (_args, as) =>
        pantry.fail ? Promise.reject(new Error('pantry down')) : Promise.resolve(pantry.grantedTo.includes(as) ? pantry.list : []),
    },
  });
  applyMigrations(host, server.migrations ?? []);
  host.setUsers([
    { id: 'u1', name: 'Dana', handle: 'dani', role: 'admin', timeZone: 'UTC' },
    { id: 'u2', name: 'Eli', handle: 'eli', role: 'member', timeZone: 'UTC' },
  ]);
  await server.setup?.(host);
  return { host, router: createMockRouter(server, host), needs, pantry };
}

export const as = (userId: string, level: 'view' | 'edit' = 'edit') => ({ level, user: { id: userId, name: userId } });

export async function view(router: MockRouter, userId = 'u1', tz = 'UTC'): Promise<BasketView> {
  const res = await router.call('GET', '/view', { ...as(userId, 'view'), query: { tz } });
  if (res.status !== 200) throw new Error(`view failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as BasketView;
}
