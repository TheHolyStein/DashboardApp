import { describe, expect, it } from 'vitest';
import type { EventPayload } from '@dash/contract';
import server from '../server/index.js';
import { need, setup, view } from './helpers.js';

type Add = EventPayload<'basket.add.request'>;
const add = (over: Partial<Add> = {}): Add => ({ sourceKey: 'cal:evt-1', name: 'Milk', qty: 2, unit: 'l', note: null, createdBy: 'u2', ...over });
const onAdd = server.on!['basket.add.request']! as (p: Add, h: never) => Promise<void>;
const onRemove = server.on!['basket.remove.request']! as (p: EventPayload<'basket.remove.request'>, h: never) => Promise<void>;

describe('basket requests', () => {
  it('the same basket.add.request twice makes one item', async () => {
    const { host, router } = await setup();
    await onAdd(add(), host as never);
    await onAdd(add(), host as never);
    const v = await view(router);
    expect(v.rows).toHaveLength(1);
    expect(v.rows[0]).toMatchObject({ name: 'Milk', qty: 2, unit: 'l', category: 'dairy', createdBy: ['u2'] });
  });

  it('a changed request updates the open item', async () => {
    const { host, router } = await setup();
    await onAdd(add(), host as never);
    await onAdd(add({ qty: 3 }), host as never);
    expect((await view(router)).rows[0]).toMatchObject({ qty: 3 });
  });

  it('basket.remove.request removes the item and a later add does not bring it back', async () => {
    const { host, router } = await setup();
    await onAdd(add(), host as never);
    await onRemove({ sourceKey: 'cal:evt-1' }, host as never);
    expect((await view(router)).rows).toEqual([]);
    await onAdd(add(), host as never);
    expect((await view(router)).rows).toEqual([]);
  });

  it('pushes a module-wide snapshot when a request changes something', async () => {
    const { host } = await setup();
    await onAdd(add(), host as never);
    expect(host.pushed).toHaveLength(1);
    expect(host.pushed[0]!.instanceId).toBeNull();
  });

  it('query.changed for shopping.needs pushes a fresh snapshot', async () => {
    const { host, needs } = await setup();
    const onChanged = server.on!['query.changed']! as (p: EventPayload<'query.changed'>, h: never) => Promise<void>;
    await onChanged({ name: 'shopping.needs', source: 'recipes' }, host as never);
    needs.list = [{ key: 'p1:i1', name: 'Salt', qty: null, qtyMax: null, unit: null, category: null, groupId: 'p1', groupTitle: 'Lasagne', groupDate: '2026-11-19', createdBy: null }];
    await onChanged({ name: 'shopping.needs', source: 'recipes' }, host as never);
    expect(host.pushed).toHaveLength(2);
    expect(Object.keys(host.pushed[1]!.data as object).sort()).toEqual(['openManual', 'rev']);
    expect(host.pushed[0]!.data).not.toEqual(host.pushed[1]!.data); // the rev moves, so clients refetch
  });

  it('the module-wide snapshot carries no recipe data (the answer is the first admin\'s, not every member\'s)', async () => {
    const { host, needs } = await setup([need({ key: 'p1:i1', name: 'Saffron', groupTitle: 'Secret Lasagne' })]);
    await onAdd(add(), host as never);
    needs.list = [need({ key: 'p1:i2', name: 'Truffle', groupTitle: 'Secret Lasagne' })];
    const onChanged = server.on!['query.changed']! as (p: EventPayload<'query.changed'>, h: never) => Promise<void>;
    await onChanged({ name: 'shopping.needs', source: 'recipes' }, host as never);
    const json = JSON.stringify(host.pushed.map((p) => p.data));
    expect(host.pushed.length).toBeGreaterThan(1);
    expect(json).not.toMatch(/Secret|Lasagne|Saffron|Truffle/);
    for (const p of host.pushed) expect(Object.keys(p.data as object).sort()).toEqual(['openManual', 'rev']);
  });
});
