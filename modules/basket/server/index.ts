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
  liveItems,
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
import { buildView, partsOf, type BasketSnapshot, type BasketView } from './snapshot.js';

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
const DoneBody = z.object({ done: z.boolean(), tz: z.string().max(64).optional() });
const KeyDoneBody = DoneBody.extend({ key: z.string().min(1).max(300) });
const OnBody = z.object({ on: z.boolean() });
const TripBody = z.object({ preset: z.enum(PRESETS), from: z.string().optional(), to: z.string().optional() });

const MAX_TRIP_DAYS = 62;

type User = Awaited<ReturnType<HostServices['users']>>[number];

function createServer() {
  let pusher: SnapshotPusher | undefined;
  let rev = 0;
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
    // Pruning is household-wide, so only the household snapshot does it (as the first admin, in the household zone):
    // a member without a grant, or in another zone, sees a different answer and would drop ticks that are still valid.
    // A failing provider also skips it.
    if (prune && failed.length === 0) {
      pruneStale(host.store.db, new Set(needs.map((n) => n.key)), new Set(needs.map((n) => n.groupId)));
    }
    return buildView(host.store.db, trip, range, needs, failed);
  }

  /**
   * Module-wide snapshot: a change marker only. It reaches every user granted on basket, including those without a
   * recipes grant, so it carries nothing derived from a provider (no titles, needs or groups). Clients render from
   * their own `GET /view` and refetch when `rev` moves. Best effort; also prunes stale state (as the first admin, in
   * the household zone), but that answer never goes into the pushed data.
   */
  async function pushSnapshot(host: HostServices): Promise<void> {
    try {
      const admin = householdOf(await host.users());
      if (!admin) return;
      await viewFor(host, admin.id, safeZone(admin.timeZone), true);
      rev = Math.max(rev + 1, host.now().getTime());
      const openManual = liveItems(host.store.db).filter((i) => !i.done).length;
      pusherOf().push(null, { rev, openManual } satisfies BasketSnapshot);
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
      /** The caller's zone, else the household's. */
      const zoneOf = async (tz: string | undefined): Promise<string> =>
        tz ? safeZone(tz) : safeZone(householdOf(await host.users())?.timeZone);

      r.get('/view', { level: 'view', query: Tz }, async (req) => viewFor(host, req.user.id, await zoneOf(req.query.tz), false));

      r.post('/items', { level: 'edit', body: NewItem }, (req) => {
        const id = newId(host.now());
        insertItem(db, { id, name: req.body.name, qty: req.body.qty ?? null, unit: req.body.unit ?? null, note: req.body.note ?? null, sourceKey: null, createdBy: req.user.id }, host.now());
        void pushSnapshot(host); // never blocks the answer (the query can take up to its 2 s timeout)
        return { id };
      });
      r.patch('/items/:id', { level: 'edit', body: PatchItem }, (req) => {
        if (!patchItem(db, req.params['id']!, req.body, req.user.id, host.now())) throw new DashError('not_found', 'Item not found');
        void pushSnapshot(host); // never blocks the answer (the query can take up to its 2 s timeout)
        return undefined;
      });
      r.delete('/items/:id', { level: 'edit' }, (req) => {
        deleteItem(db, req.params['id']!);
        void pushSnapshot(host); // never blocks the answer (the query can take up to its 2 s timeout)
        return undefined;
      });

      // The key is a merged row's key or a single need's key; a tick on a row ticks every part (needs and manual items).
      const toggleNeed = async (userId: string, key: string, done: boolean, tz: string | undefined): Promise<undefined> => {
        const trip = getTrip(db, host.now());
        const { needs } = await fetchNeeds(host, userId, tripRange(trip, host.now(), await zoneOf(tz)));
        const parts = partsOf(db, key, needs);
        if (!parts) throw new DashError('not_found', 'Row not found');
        const now = host.now();
        db.transaction(() => {
          setNeedDone(db, parts.needKeys, done, userId, now);
          for (const id of parts.itemIds) setItemDone(db, id, done, userId, now);
        });
        void pushSnapshot(host); // never blocks the answer (the query can take up to its 2 s timeout)
        return undefined;
      };
      // Body variant: the shell's api client rejects `?` and encoded `/`, `.`, `\` in paths, so the browser sends key and zone in the body.
      r.post('/needs/toggle', { level: 'edit', body: KeyDoneBody }, (req) => toggleNeed(req.user.id, req.body.key, req.body.done, req.body.tz));
      r.post('/needs/:key/toggle', { level: 'edit', body: DoneBody, query: Tz }, (req) =>
        toggleNeed(req.user.id, req.params['key']!, req.body.done, req.body.tz ?? req.query.tz),
      );
      r.post('/groups/:id/toggle', { level: 'edit', body: OnBody }, (req) => {
        setGroupOn(db, req.params['id']!, req.body.on);
        void pushSnapshot(host); // never blocks the answer (the query can take up to its 2 s timeout)
        return undefined;
      });

      r.put('/trip', { level: 'edit', body: TripBody }, (req) => {
        const { preset, from, to } = req.body;
        if (preset === 'custom' && !(from && to && isDate(from) && isDate(to))) {
          throw new DashError('invalid', 'A custom trip needs from and to dates (YYYY-MM-DD)');
        }
        if (preset === 'custom' && (Date.parse(to!) - Date.parse(from!)) / 86_400_000 + 1 > MAX_TRIP_DAYS) {
          throw new DashError('invalid', `A trip covers at most ${MAX_TRIP_DAYS} days`);
        }
        setTrip(db, { preset, from: preset === 'custom' ? from! : null, to: preset === 'custom' ? to! : null }, host.now());
        void pushSnapshot(host); // never blocks the answer (the query can take up to its 2 s timeout)
        return undefined;
      });
      r.post('/trip/new', { level: 'edit' }, () => {
        newTrip(db, host.now());
        void pushSnapshot(host); // never blocks the answer (the query can take up to its 2 s timeout)
        return undefined;
      });
    },
  });
}

export default createServer();
