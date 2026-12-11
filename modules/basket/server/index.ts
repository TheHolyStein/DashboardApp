import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest from '../manifest.js';
import {
  applyAddRequest,
  applyRemoveRequest,
  deleteItem,
  getTrip,
  insertItem,
  newTrip,
  patchItem,
  pruneStale,
  setGroupOn,
  setItemDone,
  setNeedDone,
  setTrip,
} from './items.js';
import { migrations } from './migrations.js';
import { fetchNeeds, isDate, PRESETS, safeZone, tripRange } from './needs.js';
import { buildView, partsOf, type BasketView } from './snapshot.js';

const Tz = z.object({ tz: z.string().max(64).optional() });
const NewItem = z.object({
  name: z.string().trim().min(1).max(120),
  qty: z.number().finite().nonnegative().nullish(),
  unit: z.string().max(32).nullish(),
  note: z.string().max(500).nullish(),
});
const PatchItem = z.object({
  done: z.boolean().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  qty: z.number().finite().nonnegative().nullable().optional(),
  unit: z.string().max(32).nullable().optional(),
  category: z.string().trim().min(1).max(32).optional(),
});
const DoneBody = z.object({ done: z.boolean() });
const OnBody = z.object({ on: z.boolean() });
const TripBody = z.object({ preset: z.enum(PRESETS), from: z.string().optional(), to: z.string().optional() });

type User = Awaited<ReturnType<HostServices['users']>>[number];

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('basket: setup has not run');
    return pusher;
  };

  /** The household reads as its first admin (the one whose zone and grants the module-wide snapshot uses). */
  const householdOf = (users: User[]): User | undefined => users.find((u) => u.role === 'admin');

  async function viewFor(host: HostServices, userId: string, tz: string, prune: boolean): Promise<BasketView> {
    const now = host.now();
    const trip = getTrip(host.store.db, now);
    const range = tripRange(trip, now, tz);
    const { needs, failed } = await fetchNeeds(host, userId, range);
    // Pruning needs the whole picture: a failing provider or a caller in another zone would drop ticks that are still valid.
    if (prune && failed.length === 0) {
      pruneStale(host.store.db, new Set(needs.map((n) => n.key)), new Set(needs.map((n) => n.groupId)));
    }
    return buildView(host.store.db, trip, range, needs, failed);
  }

  /** Module-wide snapshot: household data only, per the current trip in the household zone. Best effort. */
  async function pushSnapshot(host: HostServices): Promise<void> {
    try {
      const admin = householdOf(await host.users());
      if (!admin) return;
      pusherOf().push(null, await viewFor(host, admin.id, safeZone(admin.timeZone), false));
    } catch (err) {
      host.log.error('basket: pushing the snapshot failed', { err: String(err) });
    }
  }

  return defineServer({
    manifest,
    migrations,
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    on: {
      'query.changed': async (payload, host) => {
        if (payload.name === 'shopping.needs') await pushSnapshot(host);
      },
      'basket.add.request': async (req, host) => {
        const changed = applyAddRequest(
          host.store.db,
          { id: newId(host.now()), name: req.name, qty: req.qty, unit: req.unit, note: req.note, sourceKey: req.sourceKey, createdBy: req.createdBy },
          host.now(),
        );
        if (changed) await pushSnapshot(host);
      },
      'basket.remove.request': async (req, host) => {
        if (applyRemoveRequest(host.store.db, req.sourceKey)) await pushSnapshot(host);
      },
    },
    routes(r, host) {
      const db = host.store.db;
      const zoneOf = (tz: string | undefined): string => safeZone(tz);

      r.get('/view', { level: 'view', query: Tz }, (req) => viewFor(host, req.user.id, zoneOf(req.query.tz), true));

      r.post('/items', { level: 'edit', body: NewItem }, async (req) => {
        const id = newId(host.now());
        insertItem(db, { id, name: req.body.name, qty: req.body.qty ?? null, unit: req.body.unit ?? null, note: req.body.note ?? null, sourceKey: null, createdBy: req.user.id }, host.now());
        await pushSnapshot(host);
        return { id };
      });
      r.patch('/items/:id', { level: 'edit', body: PatchItem }, async (req) => {
        if (!patchItem(db, req.params['id']!, req.body, req.user.id, host.now())) throw new DashError('not_found', 'Item not found');
        await pushSnapshot(host);
        return undefined;
      });
      r.delete('/items/:id', { level: 'edit' }, async (req) => {
        deleteItem(db, req.params['id']!);
        await pushSnapshot(host);
        return undefined;
      });

      // The key is a merged row's key or a single need's key; a tick on a row ticks every part (needs and manual items).
      r.post('/needs/:key/toggle', { level: 'edit', body: DoneBody, query: Tz }, async (req) => {
        const trip = getTrip(db, host.now());
        const { needs } = await fetchNeeds(host, req.user.id, tripRange(trip, host.now(), zoneOf(req.query.tz)));
        const parts = partsOf(db, req.params['key']!, needs);
        if (!parts) throw new DashError('not_found', 'Row not found');
        const now = host.now();
        db.transaction(() => {
          setNeedDone(db, parts.needKeys, req.body.done, req.user.id, now);
          for (const id of parts.itemIds) setItemDone(db, id, req.body.done, req.user.id, now);
        });
        await pushSnapshot(host);
        return undefined;
      });
      r.post('/groups/:id/toggle', { level: 'edit', body: OnBody }, async (req) => {
        setGroupOn(db, req.params['id']!, req.body.on);
        await pushSnapshot(host);
        return undefined;
      });

      r.put('/trip', { level: 'edit', body: TripBody }, async (req) => {
        const { preset, from, to } = req.body;
        if (preset === 'custom' && !(from && to && isDate(from) && isDate(to))) {
          throw new DashError('invalid', 'A custom trip needs from and to dates (YYYY-MM-DD)');
        }
        setTrip(db, { preset, from: preset === 'custom' ? from! : null, to: preset === 'custom' ? to! : null }, host.now());
        await pushSnapshot(host);
        return undefined;
      });
      r.post('/trip/new', { level: 'edit' }, async () => {
        newTrip(db, host.now());
        await pushSnapshot(host);
        return undefined;
      });
    },
  });
}

export default createServer();
