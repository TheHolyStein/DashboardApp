import { describe, expect, it } from 'vitest';
import server from '../server/index.js';
import { createItem } from '../server/items.js';
import { createMockHostWithSetup } from '@dash/module-kit/testing';
import { NOW, USERS } from './helpers.js';

const adds = (host: { published: Array<{ name: string; payload: unknown }> }) => host.published.filter((e) => e.name === 'basket.add.request');

async function seeded() {
  // Setup runs the hand-over once on an empty table; seed old rows, then forget the guard and run setup again.
  const host = await createMockHostWithSetup(server, { now: NOW, prepare: (h) => h.setUsers(USERS) });
  const db = host.store.db;
  const a = createItem(db, { list: 'shopping', title: 'Milk', qty: '2', note: 'oat', ownerId: 'u1' }, NOW, 'UTC');
  const b = createItem(db, { list: 'shopping', title: 'Eggs', qty: '1 dozen', ownerId: 'u2' }, NOW, 'UTC');
  const c = createItem(db, { list: 'shopping', title: 'Bread', ownerId: 'u1' }, NOW, 'UTC');
  db.run('UPDATE m_todo_items SET done = 1 WHERE id = ?', [c.id]);
  await host.store.delete('handover.shopping.v1');
  host.published.length = 0;
  return { host, a, b, c };
}

describe('shopping hand-over', () => {
  it('publishes the open rows once and soft-deletes every shopping row', async () => {
    const { host, a, b } = await seeded();
    await server.setup?.(host);
    expect(adds(host).map((e) => e.payload)).toEqual([
      { sourceKey: `todo:${a.id}`, name: 'Milk', qty: 2, unit: null, note: 'oat', createdBy: 'u1' },
      { sourceKey: `todo:${b.id}`, name: 'Eggs', qty: null, unit: null, note: '1 dozen', createdBy: 'u2' },
    ]);
    expect(host.store.db.all("SELECT id FROM m_todo_items WHERE list = 'shopping' AND deleted = 0")).toEqual([]);
    expect(host.store.db.all("SELECT id FROM m_todo_items WHERE list = 'shopping'").length).toBe(3);
  });

  it('a second setup publishes nothing', async () => {
    const { host } = await seeded();
    await server.setup?.(host);
    host.published.length = 0;
    await server.setup?.(host);
    expect(host.published).toEqual([]);
  });

  it('todo.create.request for shopping goes to the basket and inserts nothing', async () => {
    const { host } = await seeded();
    await server.setup?.(host);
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
    await server.setup?.(host);
    host.published.length = 0;
    await server.on?.['todo.remove.request']?.({ sourceKey: 'calendar:x' }, host);
    expect(host.published).toEqual([{ name: 'basket.remove.request', payload: { sourceKey: 'calendar:x' } }]);
  });
});
