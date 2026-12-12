import { describe, expect, it } from 'vitest';
import server from '../server/index.js';
import { createItem } from '../server/items.js';
import { createMockHostWithSetup } from '@dash/module-kit/testing';
import { NOW, USERS } from './helpers.js';

const adds = (host: { published: Array<{ name: string; payload: unknown }> }) => host.published.filter((e) => e.name === 'basket.add.request');

async function seeded() {
  const host = await createMockHostWithSetup(server, { now: NOW, prepare: (h) => h.setUsers(USERS) });
  const db = host.store.db;
  const a = createItem(db, { list: 'shopping', title: 'Milk', qty: '2', note: 'oat', ownerId: 'u1' }, NOW, 'UTC');
  const b = createItem(db, { list: 'shopping', title: 'Eggs', qty: '1 dozen', ownerId: 'u2' }, NOW, 'UTC');
  const c = createItem(db, { list: 'shopping', title: 'Bread', ownerId: 'u1' }, NOW, 'UTC');
  db.run('UPDATE m_todo_items SET done = 1 WHERE id = ?', [c.id]);
  host.published.length = 0;
  return { host, a, b, c };
}
const run = (host: Parameters<NonNullable<typeof server.setup>>[0]) =>
  server.jobs!['handover']!({ host, instance: null, signal: new AbortController().signal });

describe('shopping hand-over job', () => {
  it('first run publishes the open rows, records them and soft-deletes every shopping row', async () => {
    const { host, a, b } = await seeded();
    await run(host);
    const sent = adds(host).map((e) => e.payload as { name: string }).sort((x, y) => y.name.localeCompare(x.name));
    expect(sent).toEqual([
      { sourceKey: `todo:${a.id}`, name: 'Milk', qty: 2, unit: null, note: 'oat', createdBy: 'u1' },
      { sourceKey: `todo:${b.id}`, name: 'Eggs', qty: null, unit: null, note: '1 dozen', createdBy: 'u2' },
    ]);
    expect(await host.store.get('handover.shopping.v1')).toMatchObject({ ids: expect.arrayContaining([a.id, b.id]) as string[] });
    expect(host.store.db.all("SELECT id FROM m_todo_items WHERE list = 'shopping' AND deleted = 0")).toEqual([]);
    expect(host.store.db.all("SELECT id FROM m_todo_items WHERE list = 'shopping'").length).toBe(3);
  });

  it('a crash during the soft-delete leaves the ids recorded; the next run finishes hiding and re-publishes them', async () => {
    const { host, a, b } = await seeded();
    host.store.db.run("CREATE TRIGGER block_hide BEFORE UPDATE ON m_todo_items BEGIN SELECT RAISE(ABORT, 'crash'); END");
    await expect(run(host)).rejects.toThrow();
    expect(await host.store.get('handover.shopping.v1')).toMatchObject({ ids: expect.arrayContaining([a.id, b.id]) as string[] });
    expect(adds(host)).toEqual([]);
    host.store.db.run('DROP TRIGGER block_hide');
    host.advance(3_600_000);
    await run(host);
    expect(adds(host).map((e) => (e.payload as { name: string }).name).sort()).toEqual(['Eggs', 'Milk']);
    expect(host.store.db.all("SELECT id FROM m_todo_items WHERE list = 'shopping' AND deleted = 0")).toEqual([]);
    const rec = await host.store.get('handover.shopping.v1');
    host.advance(3_600_000);
    await run(host);
    expect(await host.store.get('handover.shopping.v1')).toEqual(rec); // recorded once, not again
  });

  it('a second run re-publishes the same source keys and records nothing new', async () => {
    const { host } = await seeded();
    await run(host);
    const first = adds(host).map((e) => e.payload);
    const rec = await host.store.get('handover.shopping.v1');
    host.published.length = 0;
    host.advance(3_600_000);
    await run(host);
    expect(adds(host).map((e) => e.payload)).toEqual(first);
    expect(await host.store.get('handover.shopping.v1')).toEqual(rec);
  });

  it('after 30 days it publishes nothing', async () => {
    const { host } = await seeded();
    await run(host);
    host.published.length = 0;
    host.advance(30 * 86_400_000);
    await run(host);
    expect(host.published).toEqual([]);
  });

  it('todo.create.request for shopping goes to the basket and inserts nothing', async () => {
    const { host } = await seeded();
    host.published.length = 0;
    await server.on?.['todo.create.request']?.(
      { sourceKey: 'calendar:x', list: 'shopping', title: ' Soap ', due: null, assigneeId: null, icon: null, url: null },
      host,
    );
    expect(host.published).toEqual([
      { name: 'basket.add.request', payload: { sourceKey: 'calendar:x', name: 'Soap', qty: null, unit: null, note: null, createdBy: null } },
    ]);
    expect(host.store.db.all("SELECT id FROM m_todo_items WHERE source_key = 'calendar:x'")).toEqual([]);
  });

  it('todo.remove.request forwards to the basket when no todo item matches', async () => {
    const { host } = await seeded();
    host.published.length = 0;
    await server.on?.['todo.remove.request']?.({ sourceKey: 'calendar:x' }, host);
    expect(host.published).toEqual([{ name: 'basket.remove.request', payload: { sourceKey: 'calendar:x' } }]);
  });
});
