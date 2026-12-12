import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import { normalizeName } from '@dash/module-kit/food';
import manifest from '../manifest.js';
import { addItem, adjustItem, deleteItem, listItems, patchItem } from './items.js';
import { migrations } from './migrations.js';
import { buildView, isExpired, safeZone, todayIn, type PantrySnapshot } from './snapshot.js';

const Tz = z.object({ tz: z.string().max(64).optional() });
const Date10 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const NewItem = z.object({
  name: z.string().trim().min(1).max(120),
  qty: z.number().finite().nonnegative().nullish(),
  unit: z.string().max(32).nullish(),
  bestBefore: Date10.nullish(),
});
const BulkItems = z.object({ items: z.array(NewItem.pick({ name: true, qty: true, unit: true })).min(1).max(200) });
const PatchItem = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  qty: z.number().finite().nonnegative().nullable().optional(),
  unit: z.string().max(32).nullable().optional(),
  category: z.string().trim().min(1).max(32).optional(),
  bestBefore: Date10.nullable().optional(),
});
const Adjust = z.object({ delta: z.number().finite().min(-100_000).max(100_000) });

function createServer() {
  let pusher: SnapshotPusher | undefined;
  let rev = 0;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('pantry: setup has not run');
    return pusher;
  };

  /** Pushes the marker and counts; `bump` is false for the clock-driven refresh (nothing for pages to refetch). */
  function push(host: HostServices, bump: boolean): void {
    const rows = listItems(host.store.db);
    const today = todayIn(host.now(), 'UTC');
    if (bump) rev = Math.max(rev + 1, host.now().getTime());
    pusherOf().push(null, { rev, count: rows.length, expired: rows.filter((r) => isExpired(r, today)).length } satisfies PantrySnapshot);
  }
  /** Writes change what `pantry.stock` answers; the basket refreshes on this. */
  function changed(host: HostServices): void {
    push(host, true);
    host.bus.publish('query.changed', { name: 'pantry.stock', source: 'pantry' });
  }

  return defineServer({
    manifest,
    migrations,
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    jobs: {
      today: ({ host }) => {
        push(host, false);
        return Promise.resolve();
      },
    },
    answer: {
      'pantry.stock': (_ctx, _args, host) =>
        Promise.resolve(listItems(host.store.db).map((r) => ({ name: normalizeName(r.name), qty: r.qty, unit: r.unit }))),
    },
    routes(r, host) {
      const db = host.store.db;
      const zoneOf = async (tz: string | undefined): Promise<string> =>
        tz ? safeZone(tz) : safeZone((await host.users()).find((u) => u.role === 'admin')?.timeZone);

      r.get('/items', { level: 'view', query: Tz }, async (req) => buildView(listItems(db), todayIn(host.now(), await zoneOf(req.query.tz))));

      r.post('/items', { level: 'edit', body: NewItem }, (req) => {
        const id = addItem(db, newId(host.now()), req.body, req.user.id, host.now());
        changed(host);
        return { id };
      });
      // Several adds at once (e.g. the basket's "Put ticked into pantry"); merges like a single add, all or nothing.
      r.post('/items/bulk', { level: 'edit', body: BulkItems }, (req) => {
        const now = host.now();
        db.transaction(() => {
          for (const item of req.body.items) addItem(db, newId(now), item, req.user.id, now);
        });
        changed(host);
        return { count: req.body.items.length };
      });
      r.patch('/items/:id', { level: 'edit', body: PatchItem }, (req) => {
        if (!patchItem(db, req.params['id']!, req.body, req.user.id, host.now())) throw new DashError('not_found', 'Item not found');
        changed(host);
        return undefined;
      });
      r.post('/items/:id/adjust', { level: 'edit', body: Adjust }, (req) => {
        if (!adjustItem(db, req.params['id']!, req.body.delta, req.user.id, host.now())) throw new DashError('not_found', 'Item not found');
        changed(host);
        return undefined;
      });
      r.delete('/items/:id', { level: 'edit' }, (req) => {
        if (deleteItem(db, req.params['id']!)) changed(host);
        return undefined;
      });
    },
  });
}

export default createServer();
