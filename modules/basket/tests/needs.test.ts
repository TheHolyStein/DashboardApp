import { describe, expect, it } from 'vitest';
import type { EventPayload } from '@dash/contract';
import server from '../server/index.js';
import { as, need, setup, view } from './helpers.js';

const flour = [
  need({ key: 'p1:i1', name: 'Flour', qty: 600, unit: 'g' }),
  need({ key: 'p2:i1', name: 'flour', qty: 500, unit: 'g', groupId: 'p2', groupTitle: 'Bread', groupDate: '2026-11-20' }),
];
const ticks = (host: { store: { db: { all<T>(s: string): T[] } } }) => host.store.db.all<{ key: string }>('SELECT key FROM m_basket_state ORDER BY key').map((r) => r.key);

describe('basket needs', () => {
  it('merges the same ingredient across groups into one row with both sources', async () => {
    const { router } = await setup(flour);
    const v = await view(router);
    expect(v.rows).toHaveLength(1);
    expect(v.rows[0]).toMatchObject({ name: 'Flour', qty: 1.1, unit: 'kg', done: false });
    expect(v.rows[0]!.sources).toEqual([{ groupId: 'p1', title: 'Lasagne' }, { groupId: 'p2', title: 'Bread' }]);
    expect(v.groups.map((g) => g.id)).toEqual(['p1', 'p2']);
  });

  it('a group switched off leaves the totals', async () => {
    const { router } = await setup(flour);
    expect((await router.call('POST', '/groups/p1/toggle', { ...as('u1'), body: { on: false } })).status).toBe(204);
    const v = await view(router);
    expect(v.rows[0]).toMatchObject({ qty: 500, unit: 'g' });
    expect(v.groups.find((g) => g.id === 'p1')!.on).toBe(false);
    await router.call('POST', '/groups/p1/toggle', { ...as('u1'), body: { on: true } });
    expect((await view(router)).rows[0]).toMatchObject({ qty: 1.1, unit: 'kg' });
  });

  it('toggling the merged row ticks both part keys', async () => {
    const { host, router } = await setup(flour);
    const row = (await view(router)).rows[0]!;
    const res = await router.call('POST', `/needs/${encodeURIComponent(row.key)}/toggle`, { ...as('u2'), body: { done: true } });
    expect(res.status).toBe(204);
    expect(ticks(host)).toEqual(['p1:i1', 'p2:i1']);
    expect(await view(router)).toMatchObject({ rows: [{ done: true, doneBy: 'u2' }] });
    await router.call('POST', `/needs/${encodeURIComponent(row.key)}/toggle`, { ...as('u1'), body: { done: false } });
    expect(ticks(host)).toEqual([]);
  });

  it('the household snapshot drops a tick whose need disappeared; GET /view never prunes', async () => {
    const { host, router, needs } = await setup(flour);
    await router.call('POST', '/needs/p1:i1/toggle', { ...as('u1'), body: { done: true } });
    expect(ticks(host)).toEqual(['p1:i1']);
    needs.list = [];
    await view(router, 'u2'); // a member whose answer lacks the need (no grant): must not wipe the household's ticks
    await view(router, 'u1');
    expect(ticks(host)).toEqual(['p1:i1']);
    const onChanged = server.on!['query.changed']! as (p: EventPayload<'query.changed'>, h: never) => Promise<void>;
    needs.fail = true;
    await onChanged({ name: 'shopping.needs', source: 'recipes' }, host as never);
    expect(ticks(host)).toEqual(['p1:i1']); // a failing provider prunes nothing
    needs.fail = false;
    await onChanged({ name: 'shopping.needs', source: 'recipes' }, host as never);
    expect(ticks(host)).toEqual([]);
  });

  it('a custom trip covers at most 62 days', async () => {
    const { router } = await setup();
    expect((await router.call('PUT', '/trip', { ...as('u1'), body: { preset: 'custom', from: '2026-11-01', to: '2027-01-31' } })).status).toBe(422);
    expect((await router.call('PUT', '/trip', { ...as('u1'), body: { preset: 'custom', from: '2026-11-01', to: '2026-12-02' } })).status).toBe(204);
  });

  it('a failing provider keeps ticks and manual items', async () => {
    const { host, router, needs } = await setup(flour);
    await router.call('POST', '/needs/p1:i1/toggle', { ...as('u1'), body: { done: true } });
    await router.call('POST', '/items', { ...as('u1'), body: { name: 'Eggs', qty: 6 } });
    needs.fail = true;
    const v = await view(router);
    expect(v.failed.length).toBeGreaterThan(0);
    expect(v.rows.map((r) => r.name)).toEqual(['Eggs']);
    expect(ticks(host)).toEqual(['p1:i1']);
  });

  it('PUT /trip clears ticks and switch-offs; custom needs dates', async () => {
    const { host, router } = await setup(flour);
    await router.call('POST', '/needs/p1:i1/toggle', { ...as('u1'), body: { done: true } });
    await router.call('POST', '/groups/p2/toggle', { ...as('u1'), body: { on: false } });
    expect((await router.call('PUT', '/trip', { ...as('u1'), body: { preset: 'custom' } })).status).toBe(422);
    expect(ticks(host)).toEqual(['p1:i1']);
    expect((await router.call('PUT', '/trip', { ...as('u1'), body: { preset: 'custom', from: '2026-11-20', to: '2026-11-22' } })).status).toBe(204);
    expect(ticks(host)).toEqual([]);
    const v = await view(router);
    expect(v.trip).toEqual({ preset: 'custom', fromDate: '2026-11-20', toDate: '2026-11-22' });
    expect(v.groups.every((g) => g.on)).toBe(true);
  });

  it('computes the range from the trip dates in the caller zone', async () => {
    const { host, router } = await setup();
    await view(router, 'u1', 'Asia/Kolkata');
    expect(host.queried.filter((q) => q.name === 'shopping.needs').at(-1)!.args).toEqual({ from: '2026-11-15T18:30:00.000Z', to: '2026-11-22T18:30:00.000Z' });
    expect((await view(router, 'u1', 'UTC')).trip).toMatchObject({ preset: 'thisWeek', fromDate: '2026-11-16', toDate: '2026-11-22' });
  });

  it('New trip clears ticks and done manual items, keeps open ones', async () => {
    const { host, router } = await setup(flour);
    const a = (await router.call('POST', '/items', { ...as('u1'), body: { name: 'Eggs' } })).body as { id: string };
    await router.call('POST', '/items', { ...as('u1'), body: { name: 'Soap' } });
    await router.call('PATCH', `/items/${a.id}`, { ...as('u1'), body: { done: true } });
    await router.call('POST', '/needs/p1:i1/toggle', { ...as('u1'), body: { done: true } });
    await router.call('POST', '/trip/new', as('u1'));
    expect(ticks(host)).toEqual([]);
    expect((await view(router)).rows.map((r) => r.name).sort()).toEqual(['Flour', 'Soap']);
  });
});
