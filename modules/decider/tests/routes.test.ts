import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import { createServer } from '../server/index.js';
import type { DecisionResult, ListFull, Snapshot } from '../manifest.js';

const T0 = new Date('2026-12-12T18:00:00.000Z');

async function setup(values: number[] = [0]) {
  let i = 0;
  const server = createServer({ int: (min, max) => Math.min(Math.max(values[i++ % values.length] as number, min), max - 1) });
  const host = await createMockHostWithSetup(server, { now: T0 });
  return { host, router: createMockRouter(server, host) };
}
const edit = { level: 'edit' as const };

describe('dice', () => {
  it('rolls with the injected rng, records who and when, pushes the shared snapshot', async () => {
    const { host, router } = await setup([3, 5]);
    const res = await router.call('POST', '/roll', { ...edit, body: { notation: '2d6+1' }, user: { name: 'Mia' } });
    expect(res.status).toBe(200);
    const r = res.body as DecisionResult;
    expect(r).toMatchObject({ kind: 'dice', label: '2d6+1', rolls: [3, 5], total: 9, modifier: 1, by: 'Mia', at: T0.toISOString() });
    expect(host.pushed).toHaveLength(1);
    expect(host.pushed[0]?.instanceId).toBeNull();
    expect((host.pushed[0]?.data as Snapshot).results[0]?.id).toBe(r.id);
  });
  it('rejects bad notation with 422 and a viewer with 403', async () => {
    const { router } = await setup();
    for (const notation of ['21d6', '2d1', '2d1001', '0d6', 'x', '']) {
      expect((await router.call('POST', '/roll', { ...edit, body: { notation } })).status, notation).toBe(422);
    }
    expect((await router.call('POST', '/roll', { level: 'edit', body: {} })).status).toBe(422);
    expect((await router.call('POST', '/roll', { level: 'view', body: { notation: 'd6' } })).status).toBe(403);
  });
});

describe('coin', () => {
  it('flips heads or tails and needs edit', async () => {
    const { router } = await setup([0, 1]);
    expect(((await router.call('POST', '/coin', edit)).body as DecisionResult).coin).toBe('heads');
    expect(((await router.call('POST', '/coin', edit)).body as DecisionResult).coin).toBe('tails');
    expect((await router.call('POST', '/coin', { level: 'view' })).status).toBe(403);
  });
});

describe('lists', () => {
  const make = async (router: Awaited<ReturnType<typeof setup>>['router'], kind: 'pick' | 'rotation', name: string, items: string[]) =>
    (await router.call('POST', '/lists', { ...edit, body: { kind, name, items } })).body as ListFull;

  it('creates, lists, validates and deletes (204)', async () => {
    const { host, router } = await setup();
    const l = await make(router, 'pick', 'Dinner', ['Pizza', 'Soup']);
    expect(l).toMatchObject({ kind: 'pick', name: 'Dinner', items: ['Pizza', 'Soup'], used: [] });
    expect(((await router.call('GET', '/lists', { level: 'view' })).body as ListFull[]).map((x) => x.name)).toEqual(['Dinner']);
    expect((host.pushed.at(-1)?.data as Snapshot).lists).toEqual([{ id: l.id, kind: 'pick', name: 'Dinner', count: 2 }]);
    expect((await router.call('POST', '/lists', { ...edit, body: { kind: 'rotation', name: 'x', items: ['one'] } })).status).toBe(422);
    expect((await router.call('POST', '/lists', { ...edit, body: { kind: 'rotation', name: 'x', items: ['a', 'A'] } })).status).toBe(422);
    expect((await router.call('POST', '/lists', { ...edit, body: { kind: 'pick', name: '', items: ['a'] } })).status).toBe(422);
    expect((await router.call('POST', '/lists', { level: 'view', body: { kind: 'pick', name: 'x', items: ['a'] } })).status).toBe(403);
    expect((await router.call('DELETE', `/lists/${l.id}`, { level: 'view' })).status).toBe(403);
    expect((await router.call('DELETE', `/lists/${l.id}`, edit)).status).toBe(204);
    expect((await router.call('POST', `/lists/${l.id}/pick`, edit)).status).toBe(404);
  });

  it('picks one option at random', async () => {
    const { router } = await setup([1]);
    const l = await make(router, 'pick', 'Dinner', ['Pizza', 'Soup', 'Pasta']);
    const r = (await router.call('POST', `/lists/${l.id}/pick`, { ...edit, user: { name: 'Tom' } })).body as DecisionResult;
    expect(r).toMatchObject({ kind: 'pick', label: 'Dinner', text: 'Soup', by: 'Tom', size: 3 });
    expect((await router.call('POST', `/lists/${l.id}/pick`, { level: 'view' })).status).toBe(403);
  });

  it('rotation never repeats within a cycle, then resets', async () => {
    const { router } = await setup([0]);
    const l = await make(router, 'rotation', 'Bins', ['Ann', 'Ben', 'Cy']);
    const turn = async () => (await router.call('POST', `/lists/${l.id}/pick`, edit)).body as DecisionResult;
    const first = [await turn(), await turn(), await turn()];
    expect(first.map((r) => r.text).sort()).toEqual(['Ann', 'Ben', 'Cy']);
    expect(first.map((r) => r.remaining)).toEqual([2, 1, 0]);
    expect(((await router.call('GET', '/lists', { level: 'view' })).body as ListFull[])[0]?.used).toHaveLength(3);
    const next = await turn();
    expect(next.remaining).toBe(2);
    expect(((await router.call('GET', '/lists', { level: 'view' })).body as ListFull[])[0]?.used).toEqual([next.text]);
  });

  it('renaming a member who had a turn keeps the turn', async () => {
    const { router } = await setup([0]);
    const l = await make(router, 'rotation', 'Bins', ['Ann', 'Ben', 'Cy']);
    await router.call('POST', `/lists/${l.id}/pick`, edit); // Ann
    const put = await router.call('PUT', `/lists/${l.id}`, { ...edit, body: { kind: 'rotation', name: 'Bins', items: ['Anna', 'Ben', 'Cy'] } });
    expect((put.body as ListFull).used).toEqual(['Anna']);
    const next = (await router.call('POST', `/lists/${l.id}/pick`, edit)).body as DecisionResult;
    expect(next.text).not.toBe('Anna');
  });

  it('editing a rotation keeps the turns of members that stay', async () => {
    const { router } = await setup([0]);
    const l = await make(router, 'rotation', 'Bins', ['Ann', 'Ben']);
    await router.call('POST', `/lists/${l.id}/pick`, edit); // Ann
    const put = await router.call('PUT', `/lists/${l.id}`, { ...edit, body: { kind: 'rotation', name: 'Bins', items: ['Ann', 'Cy'] } });
    expect((put.body as ListFull).used).toEqual(['Ann']);
    expect((await router.call('PUT', `/lists/${l.id}`, { ...edit, body: { kind: 'pick', name: 'Bins', items: ['Ann', 'Cy'] } })).status).toBe(422);
  });
});

describe('history', () => {
  it('the snapshot holds the last 10 newest first; the table is pruned', async () => {
    const { host, router } = await setup([0]);
    for (let i = 0; i < 60; i++) {
      host.advance(1000);
      await router.call('POST', '/roll', { ...edit, body: { notation: 'd6' } });
    }
    const snap = (await router.call('GET', '/snapshot', { level: 'view' })).body as Snapshot;
    expect(snap.results).toHaveLength(10);
    expect((snap.results[0]?.at ?? '') > (snap.results[9]?.at ?? '')).toBe(true);
    expect(host.store.db.all<{ n: number }>('SELECT COUNT(*) AS n FROM m_decider_results')[0]?.n).toBeLessThanOrEqual(51);
  });
});
