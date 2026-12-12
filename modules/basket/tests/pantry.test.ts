import { describe, expect, it } from 'vitest';
import type { EventPayload } from '@dash/contract';
import server from '../server/index.js';
import { as, need, setup, view } from './helpers.js';

const flour = (qty: number, unit: string | null = 'g') => need({ key: 'p1:i1', name: 'Flour', qty, unit });
const row = async (router: Awaited<ReturnType<typeof setup>>['router'], name: string, user = 'u1') =>
  (await view(router, user)).rows.find((r) => r.name === name)!;

describe('pantry subtraction', () => {
  it('a fully covered need moves to "at home" and says what is held', async () => {
    const { router, pantry } = await setup([flour(400)]);
    pantry.list = [{ name: 'flour', qty: 500, unit: 'g' }];
    expect(await row(router, 'Flour')).toMatchObject({ qty: 400, atHome: true, anyway: false, have: { qty: 500, unit: 'g' } });
  });

  it('a partly covered need shrinks and shows what is at home', async () => {
    const { router, pantry } = await setup([flour(600)]);
    pantry.list = [{ name: 'flour', qty: 200, unit: 'g' }];
    expect(await row(router, 'Flour')).toMatchObject({ qty: 400, atHome: false, have: { qty: 200, unit: 'g' } });
  });

  it('converts units in the same family (kg in the pantry, g needed) and sums several entries', async () => {
    const { router, pantry } = await setup([flour(1200)]);
    pantry.list = [{ name: 'flour', qty: 1, unit: 'kg' }, { name: 'flour', qty: 100, unit: 'g' }];
    expect(await row(router, 'Flour')).toMatchObject({ qty: 0.1, unit: 'kg', atHome: false, have: { qty: 1.1, unit: 'kg' } });
  });

  it('an unknown pantry quantity covers any need', async () => {
    const { router, pantry } = await setup([need({ key: 'p1:i2', name: 'Salt', qty: 2, unit: 'tsp' })]);
    pantry.list = [{ name: 'salt', qty: null, unit: null }];
    expect(await row(router, 'Salt')).toMatchObject({ atHome: true, qty: 2 });
  });

  it('an incompatible unit changes nothing', async () => {
    const { router, pantry } = await setup([flour(400)]);
    pantry.list = [{ name: 'flour', qty: 3, unit: 'cup' }];
    expect(await row(router, 'Flour')).toMatchObject({ qty: 400, atHome: false, have: null });
  });

  it('stock of zero does not cover', async () => {
    const { router, pantry } = await setup([flour(400)]);
    pantry.list = [{ name: 'flour', qty: 0, unit: 'g' }];
    expect(await row(router, 'Flour')).toMatchObject({ atHome: false, have: null });
  });

  it('manual items are subtracted too', async () => {
    const { router, pantry } = await setup();
    await router.call('POST', '/items', { ...as('u1'), body: { name: 'Rice', qty: 1, unit: 'kg' } });
    pantry.list = [{ name: 'rice', qty: 2, unit: 'kg' }];
    expect(await row(router, 'Rice')).toMatchObject({ atHome: true });
  });

  it('a failing pantry subtracts nothing, keeps the list and is flagged', async () => {
    const { router, pantry } = await setup([flour(400)]);
    pantry.list = [{ name: 'flour', qty: 500, unit: 'g' }];
    pantry.fail = true;
    const v = await view(router);
    expect(v.pantryFailed).toBe(true);
    expect(v.rows[0]).toMatchObject({ qty: 400, atHome: false, have: null });
    pantry.fail = false;
    expect((await view(router)).pantryFailed).toBe(false);
  });

  it('a member without a pantry grant gets no subtraction (and no failure)', async () => {
    const { router, pantry } = await setup([flour(400)]);
    pantry.list = [{ name: 'flour', qty: 500, unit: 'g' }];
    pantry.grantedTo = ['u1'];
    expect(await row(router, 'Flour', 'u2')).toMatchObject({ qty: 400, atHome: false, have: null });
    expect((await view(router, 'u2')).pantryFailed).toBe(false);
    expect(await row(router, 'Flour', 'u1')).toMatchObject({ atHome: true });
  });
});

describe('Buy anyway', () => {
  it('keeps a covered row on the list for this trip, toggles back, and a new trip resets it', async () => {
    const { router, pantry } = await setup([flour(400)]);
    pantry.list = [{ name: 'flour', qty: 500, unit: 'g' }];
    const key = (await row(router, 'Flour')).key;
    expect((await router.call('POST', '/anyway', { ...as('u1'), body: { key, on: true } })).status).toBe(204);
    expect(await row(router, 'Flour')).toMatchObject({ atHome: false, anyway: true, qty: 400 });
    await router.call('POST', '/anyway', { ...as('u1'), body: { key, on: false } });
    expect(await row(router, 'Flour')).toMatchObject({ atHome: true, anyway: false });
    await router.call('POST', '/anyway', { ...as('u1'), body: { key, on: true } });
    await router.call('POST', '/trip/new', as('u1'));
    expect(await row(router, 'Flour')).toMatchObject({ atHome: true, anyway: false });
  });

  it('needs the edit level', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/anyway', { ...as('u2', 'view'), body: { key: 'x', on: true } })).status).toBe(403);
  });
});

describe('put ticked into the pantry', () => {
  it('emits pantry.add.request for ticked rows, clears the ticks and removes ticked manual items', async () => {
    const { host, router, pantry } = await setup([flour(600), need({ key: 'p1:i3', name: 'Egg', qty: 6 })]);
    pantry.list = [{ name: 'flour', qty: 200, unit: 'g' }];
    await router.call('POST', '/items', { ...as('u1'), body: { name: 'Soap' } });
    await router.call('POST', '/items', { ...as('u1'), body: { name: 'Tea', qty: 1 } });
    for (const name of ['Flour', 'Soap']) {
      const key = (await row(router, name)).key;
      await router.call('POST', '/needs/toggle', { ...as('u2'), body: { key, done: true } });
    }
    const res = await router.call('POST', '/pantry/put', { ...as('u2'), body: { tz: 'UTC' } });
    expect(res.body).toEqual({ count: 2 });
    const sent = host.published.filter((p) => p.name === 'pantry.add.request').map((p) => p.payload as EventPayload<'pantry.add.request'>);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.by).toBe('u2');
    expect(sent[0]!.items).toEqual(expect.arrayContaining([{ name: 'Flour', qty: 400, unit: 'g' }, { name: 'Soap', qty: null, unit: null }]));
    const v = await view(router);
    expect(v.rows.map((r) => r.name).sort()).toEqual(['Egg', 'Flour', 'Tea']);
    expect(v.rows.every((r) => !r.done)).toBe(true);
  });

  it('with nothing ticked it sends nothing', async () => {
    const { host, router } = await setup([flour(600)]);
    expect((await router.call('POST', '/pantry/put', { ...as('u1'), body: {} })).body).toEqual({ count: 0 });
    expect(host.published.filter((p) => p.name === 'pantry.add.request')).toHaveLength(0);
  });

  it('a pantry.stock change refreshes the snapshot', async () => {
    const { host, pantry } = await setup([flour(400)]);
    const before = host.pushed.length;
    pantry.list = [{ name: 'flour', qty: 500, unit: 'g' }];
    const onChanged = server.on!['query.changed']! as (p: EventPayload<'query.changed'>, h: never) => Promise<void>;
    await onChanged({ name: 'pantry.stock', source: 'pantry' }, host as never);
    expect(host.pushed.length).toBeGreaterThan(before);
  });
});
