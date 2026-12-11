import { describe, expect, it } from 'vitest';
import type { QueryResult } from '@dash/contract';
import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { createItem } from '../server/items.js';
import { add, setup } from './helpers.js';

const RANGE = { from: '2026-12-10T00:00:00.000Z', to: '2026-12-20T00:00:00.000Z' };
const ask = async (host: Parameters<NonNullable<typeof server.answer>['dated.items'] & object>[2], userId: string, now: Date): Promise<Array<QueryResult<'dated.items'>>> =>
  (await server.answer?.['dated.items']?.({ userId, now }, RANGE, host)) ?? [];

describe('dated.items', () => {
  it('lists an item due in range with toggleUrl and createdBy', async () => {
    const { host, router } = await setup();
    const item = await add(router, 'u1', { title: 'Tax', list: 'deadline', due: '2026-12-14' });
    const out = await ask(host, 'u1', host.now());
    expect(out).toEqual([
      expect.objectContaining({
        id: item.id,
        kind: 'todo',
        allDay: true,
        done: false,
        createdBy: 'u1',
        creatorLabel: 'Dana',
        toggleUrl: `/api/m/todo/items/${item.id}/toggle`,
        href: '?p=calendar&pp.view=day&pp.date=2026-12-14',
      }),
    ]);
  });

  it('a due with a time is not all-day; out of range is left out', async () => {
    const { host, router } = await setup();
    await add(router, 'u1', { title: 'Call', list: 'deadline', due: '2026-12-15T10:30:00Z' });
    await add(router, 'u1', { title: 'Late', list: 'deadline', due: '2027-01-01' });
    const out = await ask(host, 'u1', host.now());
    expect(out.map((i) => [i.title, i.allDay])).toEqual([['Call', false]]);
  });

  it("does not return a private item of u1 to u2, and leaves out sub-items", async () => {
    const { host, router } = await setup();
    const p = await add(router, 'u1', { title: 'Mine', list: 'deadline', due: '2026-12-14', visibility: 'private' });
    await add(router, 'u1', { title: 'Sub', parentId: p.id, due: '2026-12-14' });
    expect((await ask(host, 'u2', host.now())).length).toBe(0);
    expect((await ask(host, 'u1', host.now())).map((i) => i.title)).toEqual(['Mine']);
  });

  it('publishes query.changed after a write', async () => {
    const { host, router } = await setup();
    await add(router, 'u1', { title: 'X' });
    expect(host.published.filter((e) => e.name === 'query.changed')).toEqual([
      { name: 'query.changed', payload: { name: 'dated.items', source: 'todo' } },
    ]);
  });
});

runServerContractSuite(server, {
  moduleDir: import.meta.dirname + '/..',
  queryPrivacy: {
    owner: 'u1',
    other: 'u2',
    seed: (host) => {
      createItem(host.store.db, { list: 'deadline', title: 'Private', ownerId: 'u1', visibility: 'private', due: new Date(host.now().getTime() + 86_400_000).toISOString() }, host.now(), 'UTC');
      return Promise.resolve();
    },
  },
});
