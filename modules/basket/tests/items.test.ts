import { describe, expect, it, vi } from 'vitest';
import { as, need, setup, view } from './helpers.js';

describe('manual items', () => {
  it('creates, edits, ticks and deletes an item with a guessed category', async () => {
    const { host, router } = await setup();
    const res = await router.call('POST', '/items', { ...as('u2'), body: { name: ' Butter ', qty: 250, unit: 'g' } });
    expect(res.status).toBe(200);
    const id = (res.body as { id: string }).id;
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect((await view(router)).rows[0]).toMatchObject({ name: 'Butter', qty: 250, unit: 'g', category: 'dairy', createdBy: ['u2'], manualId: id, done: false });

    await router.call('PATCH', `/items/${id}`, { ...as('u1'), body: { qty: 500, category: 'pantry' } });
    await router.call('PATCH', `/items/${id}`, { ...as('u1'), body: { done: true } });
    expect((await view(router)).rows[0]).toMatchObject({ qty: 500, category: 'pantry', done: true, doneBy: 'u1' });

    expect((await router.call('DELETE', `/items/${id}`, as('u1'))).status).toBe(204);
    expect((await view(router)).rows).toEqual([]);
    expect((await router.call('PATCH', `/items/${id}`, { ...as('u1'), body: { done: true } })).status).toBe(404);
    await vi.waitFor(() => expect(host.pushed.length).toBeGreaterThan(0));
  });

  it('a manual item merges with a matching need and ticking the row ticks both', async () => {
    const { host, router } = await setup([need({ key: 'p1:i1', name: 'Milk', qty: 500, unit: 'ml' })]);
    await router.call('POST', '/items', { ...as('u1'), body: { name: 'milk', qty: 1, unit: 'l' } });
    const row = (await view(router)).rows[0]!;
    expect(row).toMatchObject({ qty: 1.5, unit: 'l' });
    await router.call('POST', `/needs/${encodeURIComponent(row.key)}/toggle`, { ...as('u1'), body: { done: true } });
    expect((await view(router)).rows[0]!.done).toBe(true);
    expect(host.store.db.all('SELECT key FROM m_basket_state')).toHaveLength(1);
  });

  it('POST /needs/toggle takes key and tz in the body', async () => {
    const { router } = await setup([need({ key: 'p1:i1', name: 'onion', qty: 1 })]);
    const row = (await view(router)).rows[0]!;
    const res = await router.call('POST', '/needs/toggle', { ...as('u1'), body: { key: row.key, done: true, tz: 'Asia/Kolkata' } });
    expect(res.status).toBe(204);
    expect((await view(router)).rows[0]!.done).toBe(true);
    expect((await router.call('POST', '/needs/toggle', { ...as('u1'), body: { key: 'nope', done: true } })).status).toBe(404);
  });

  it('concurrent toggles leave one state row and the view shows it done', async () => {
    const { host, router } = await setup([need({ key: 'p1:i1', name: 'Salt' })]);
    const toggle = (u: string) => router.call('POST', '/needs/p1:i1/toggle', { ...as(u), body: { done: true } });
    const out = await Promise.all([toggle('u1'), toggle('u2')]);
    expect(out.map((o) => o.status)).toEqual([204, 204]);
    expect(host.store.db.all('SELECT key FROM m_basket_state')).toHaveLength(1);
    expect((await view(router)).rows[0]!.done).toBe(true);
  });

  it('an unknown row key is 404; invalid bodies are 422', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/needs/nope/toggle', { ...as('u1'), body: { done: true } })).status).toBe(404);
    expect((await router.call('POST', '/items', { ...as('u1'), body: { name: '' } })).status).toBe(422);
  });

  it('a viewer may read but not write (the router enforces the level)', async () => {
    const { router } = await setup();
    expect((await router.call('GET', '/view', { ...as('u2', 'view') })).status).toBe(200);
    for (const [m, p, body] of [
      ['POST', '/items', { name: 'x' }],
      ['PATCH', '/items/a', { done: true }],
      ['DELETE', '/items/a', undefined],
      ['POST', '/needs/k/toggle', { done: true }],
      ['POST', '/groups/g/toggle', { on: false }],
      ['PUT', '/trip', { preset: 'today' }],
      ['POST', '/trip/new', undefined],
    ] as const) {
      expect((await router.call(m, p, { ...as('u2', 'view'), body })).status, `${m} ${p}`).toBe(403);
    }
  });
});
