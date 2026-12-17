import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { dayOf, isDate } from '../server/index.js';

const USERS = [
  { id: 'u1', name: 'Dana', handle: 'dana', role: 'admin' as const, timeZone: 'UTC' },
  { id: 'u2', name: 'Eli', handle: 'eli', role: 'member' as const, timeZone: 'Pacific/Auckland' },
  { id: 'u3', name: 'Mia', handle: 'mia', role: 'member' as const, timeZone: 'UTC' },
];
const as = (id: string, level: 'view' | 'edit' = 'edit') => {
  const u = USERS.find((x) => x.id === id)!;
  return { level, user: { id, name: u.name, role: u.role } };
};

async function setup() {
  const host = await createMockHostWithSetup(server, {
    now: new Date('2026-12-12T18:00:00Z'),
    prepare: (h) => h.setUsers(USERS),
  });
  return { host, router: createMockRouter(server, host) };
}

const groceries = { description: 'Groceries', amount: 3001, participants: ['u1', 'u2', 'u3'], date: '2026-12-10', category: 'food' };

describe('dates', () => {
  it('validates and zones', () => {
    expect(isDate('2026-02-29')).toBe(false);
    expect(isDate('2028-02-29')).toBe(true);
    expect(dayOf(new Date('2026-12-12T18:00:00Z'), 'Pacific/Auckland')).toBe('2026-12-13');
  });
});

describe('expenses', () => {
  it('creates with payer defaulting to the caller and the local date, splitting exactly', async () => {
    const { router } = await setup();
    const res = await router.call('POST', '/expenses', { ...as('u2'), body: { description: 'Taxi', amount: 1001, participants: ['u1', 'u2', 'u3'] } });
    expect(res.status).toBe(200);
    const list = (await router.call('GET', '/expenses', as('u1', 'view'))).body as { items: Array<{ payer: string; date: string; parts: Array<{ cents: number }> }> };
    expect(list.items[0]?.payer).toBe('u2');
    expect(list.items[0]?.date).toBe('2026-12-13'); // Auckland local day
    expect(list.items[0]?.parts.map((p) => p.cents)).toEqual([334, 334, 333]);
  });

  it('balances add up and settlements count; suggestions follow', async () => {
    const { router } = await setup();
    await router.call('POST', '/expenses', { ...as('u1'), body: groceries });
    const ov = async () =>
      (await router.call('GET', '/overview', as('u3', 'view'))).body as {
        balances: Array<{ userId: string; cents: number }>;
        transfers: Array<{ from: string; to: string; amount: number }>;
        totals: { current: { total: number; byCategory: unknown[] }; previous: { total: number } };
      };
    const o1 = await ov();
    expect(o1.balances.map((b) => b.cents)).toEqual([2000, -1000, -1000]);
    expect(o1.balances.reduce((a, b) => a + b.cents, 0)).toBe(0);
    expect(o1.transfers).toEqual([{ from: 'u2', to: 'u1', amount: 1000 }, { from: 'u3', to: 'u1', amount: 1000 }]);
    expect(o1.totals.current.total).toBe(3001);
    expect(o1.totals.previous.total).toBe(0);
    const rec = await router.call('POST', '/settlements', { ...as('u2'), body: { from: 'u2', to: 'u1', amount: 1000 } });
    expect(rec.status).toBe(200);
    const o2 = await ov();
    expect(o2.balances.map((b) => b.cents)).toEqual([1000, 0, -1000]);
    expect(o2.transfers).toEqual([{ from: 'u3', to: 'u1', amount: 1000 }]);
  });

  it('shares split', async () => {
    const { router } = await setup();
    await router.call('POST', '/expenses', { ...as('u1'), body: { description: 'Rent', amount: 1000, participants: ['u1', 'u2'], split: 'shares', shares: [1, 3], date: '2026-11-30' } });
    const o = (await router.call('GET', '/overview', as('u1', 'view'))).body as { balances: Array<{ cents: number }>; totals: { previous: { total: number } } };
    expect(o.balances.map((b) => b.cents)).toEqual([750, -750, 0]);
    expect(o.totals.previous.total).toBe(1000);
  });

  it('rejects bad input: 422, unknown users, shares mismatch; viewers get 403', async () => {
    const { router } = await setup();
    const post = (body: unknown, who = as('u1')) => router.call('POST', '/expenses', { ...who, body });
    expect((await post({ ...groceries, amount: 0 })).status).toBe(422);
    expect((await post({ ...groceries, amount: 1.5 })).status).toBe(422);
    expect((await post({ ...groceries, participants: [] })).status).toBe(422);
    expect((await post({ ...groceries, participants: ['u1', 'u1'] })).status).toBe(422);
    expect((await post({ ...groceries, split: 'shares', shares: [1] })).status).toBe(422);
    expect((await post({ ...groceries, date: '2026-13-01' })).status).toBe(422);
    expect((await post({ ...groceries, participants: ['u1', 'ghost'] })).status).toBe(422);
    expect((await post({ ...groceries, payer: 'ghost' })).status).toBe(422);
    expect((await post(groceries, as('u1', 'view'))).status).toBe(403);
    expect((await router.call('POST', '/settlements', { ...as('u1'), body: { from: 'u1', to: 'u1', amount: 5 } })).status).toBe(422);
    expect((await router.call('POST', '/settlements', { ...as('u1'), body: { from: 'u1', to: 'ghost', amount: 5 } })).status).toBe(422);
    expect((await router.call('POST', '/settlements', { ...as('u1', 'view'), body: { from: 'u1', to: 'u2', amount: 5 } })).status).toBe(403);
  });

  it('only the creator or an admin may edit or delete', async () => {
    const { router } = await setup();
    const { id } = (await router.call('POST', '/expenses', { ...as('u2'), body: groceries })).body as { id: string };
    expect((await router.call('PUT', `/expenses/${id}`, { ...as('u3'), body: groceries })).status).toBe(403);
    expect((await router.call('DELETE', `/expenses/${id}`, as('u3'))).status).toBe(403);
    expect((await router.call('PUT', `/expenses/${id}`, { ...as('u2'), body: { ...groceries, amount: 500 } })).status).toBe(204);
    const l = (await router.call('GET', '/expenses', as('u3', 'view'))).body as { items: Array<{ amount: number; canEdit: boolean }> };
    expect(l.items[0]).toMatchObject({ amount: 500, canEdit: false });
    expect((await router.call('DELETE', `/expenses/${id}`, as('u1'))).status).toBe(204); // admin
    expect((await router.call('DELETE', `/expenses/${id}`, as('u1'))).status).toBe(404);
  });

  it('settlements: creator or admin may delete', async () => {
    const { router } = await setup();
    const { id } = (await router.call('POST', '/settlements', { ...as('u2'), body: { from: 'u2', to: 'u1', amount: 100 } })).body as { id: string };
    expect((await router.call('DELETE', `/settlements/${id}`, as('u3'))).status).toBe(403);
    expect((await router.call('DELETE', `/settlements/${id}`, as('u2'))).status).toBe(204);
  });

  it('filters the list', async () => {
    const { router } = await setup();
    await router.call('POST', '/expenses', { ...as('u1'), body: groceries });
    await router.call('POST', '/expenses', { ...as('u2'), body: { description: 'Cinema', amount: 2000, participants: ['u2', 'u3'], date: '2026-11-02', category: 'fun' } });
    const get = async (query: Record<string, string>) =>
      ((await router.call('GET', '/expenses', { ...as('u1', 'view'), query })).body as { items: Array<{ description: string }> }).items.map((i) => i.description);
    expect(await get({})).toEqual(['Groceries', 'Cinema']);
    expect(await get({ q: 'cin' })).toEqual(['Cinema']);
    expect(await get({ category: 'food' })).toEqual(['Groceries']);
    expect(await get({ month: '2026-11' })).toEqual(['Cinema']);
    expect(await get({ payer: 'u2' })).toEqual(['Cinema']);
    expect(await get({ user: 'u1' })).toEqual(['Groceries']);
  });

  it('pushes a household snapshot with the configured currency', async () => {
    const { host, router } = await setup();
    host.setConfig({ currency: 'USD' });
    await router.call('POST', '/expenses', { ...as('u1'), body: groceries });
    const last = host.pushed.at(-1)!;
    expect(last.instanceId).toBeNull();
    expect(last.data).toMatchObject({ currency: 'USD', count: 1, last: { description: 'Groceries', payerName: 'Dana' } });
  });

  it('overview and me work for viewers', async () => {
    const { router } = await setup();
    expect((await router.call('GET', '/me', as('u2', 'view'))).body).toEqual({ userId: 'u2', isAdmin: false });
    expect((await router.call('GET', '/overview', as('u2', 'view'))).status).toBe(200);
  });

  it('a removed user stays settleable and an expense with them stays editable unchanged', async () => {
    const { host, router } = await setup();
    const { id } = (await router.call('POST', '/expenses', { ...as('u1'), body: groceries })).body as { id: string };
    host.setUsers(USERS.filter((u) => u.id !== 'u3')); // Mia leaves
    const bal = async () => ((await router.call('GET', '/overview', as('u1', 'view'))).body as { balances: Array<{ userId: string; cents: number }> }).balances;
    const before = await bal();
    expect(before.find((b) => b.userId === 'u3')?.cents).toBe(-1000);
    // new expenses still need current users
    expect((await router.call('POST', '/expenses', { ...as('u1'), body: { ...groceries, participants: ['u1', 'u3'] } })).status).toBe(422);
    // saving the old expense unchanged keeps her share
    expect((await router.call('PUT', `/expenses/${id}`, { ...as('u1'), body: groceries })).status).toBe(204);
    expect(await bal()).toEqual(before);
    // but a user that was never on it is rejected
    expect((await router.call('PUT', `/expenses/${id}`, { ...as('u1'), body: { ...groceries, participants: ['u1', 'ghost'] } })).status).toBe(422);
    // her debt can be recorded
    expect((await router.call('POST', '/settlements', { ...as('u1'), body: { from: 'u3', to: 'u1', amount: 1000 } })).status).toBe(200);
    expect((await bal()).find((b) => b.userId === 'u3')?.cents ?? 0).toBe(0);
    expect((await router.call('POST', '/settlements', { ...as('u1'), body: { from: 'ghost', to: 'u1', amount: 5 } })).status).toBe(422);
  });

  it('ignores an identical settlement within 10 seconds', async () => {
    const { host, router } = await setup();
    const body = { from: 'u2', to: 'u1', amount: 700 };
    const a = (await router.call('POST', '/settlements', { ...as('u2'), body })).body as { id: string };
    const b = (await router.call('POST', '/settlements', { ...as('u2'), body })).body as { id: string };
    expect(b.id).toBe(a.id);
    const ov = async () => ((await router.call('GET', '/overview', as('u1', 'view'))).body as { settlements: unknown[] }).settlements.length;
    expect(await ov()).toBe(1);
    host.advance(11_000);
    await router.call('POST', '/settlements', { ...as('u2'), body });
    expect(await ov()).toBe(2);
  });
});
