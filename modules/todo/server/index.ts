import { z } from 'zod';
import { DashError, TodoList, type EventName, type EventPayload, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { LISTS, type ItemList } from '../manifest.js';
import { bucketer } from './buckets.js';
import { answerDated } from './dated.js';
import {
  accessible,
  childIds,
  clearDone,
  completeItem,
  createItem,
  deleteItem,
  isMine,
  progressOf,
  purgeDone,
  reopenItem,
  toWire,
  updateItem,
  wireOf,
  visibleItems,
  type Patch,
} from './items.js';
import { migrations } from './migrations.js';
import { applyCreateRequest, applyReadLater, applyRemoveRequest, handoverRequests, hideShopping, openShoppingIds, shoppingToBasket, type Applied } from './requests.js';
import { buildSnapshot, buildSummary, sortItems, type DaySummary } from './snapshot.js';

const REV_KEY = 'rev';
const ORDER_PREFIX = 'order:';
const PURGE_DONE_DAYS = 30;
const MAX_ORDER = 500;
const HANDOVER_KEY = 'handover.shopping.v1';
const HANDOVER_DAYS = 30;

const fields = {
  icon: z.string().max(32).nullish(),
  note: z.string().nullish(),
  qty: z.string().nullish(),
  due: z.string().max(40).nullish(),
  assigneeId: z.string().max(80).nullish(),
  /** The `@handle` of a user, resolved by the server (the client does not know ids). */
  assigneeHandle: z.string().max(64).nullish(),
  visibility: z.enum(['private', 'shared']).optional(),
  url: z.string().nullish(),
  repeatEvery: z.number().int().nullish(),
  repeatUnit: z.enum(['day', 'week', 'month']).nullish(),
  rotation: z.array(z.string().max(80)).optional(),
};
const NewBody = z.object({ list: TodoList, title: z.string(), parentId: z.string().max(80).nullish(), ...fields });
const PatchBody = z.object({ version: z.number().int(), list: TodoList.optional(), title: z.string().optional(), ...fields });
const DoneBody = z.object({ version: z.number().int(), done: z.boolean() });
const VersionBody = z.object({ version: z.number().int() }).optional();
const VersionQuery = z.object({ version: z.coerce.number().int().optional() });
const ClearBody = z.object({ list: TodoList });
const OrderBody = z.object({ list: TodoList, ids: z.array(z.string()).max(MAX_ORDER) });
const ListQuery = z.object({ list: TodoList.optional(), show: z.enum(['mine', 'all']).optional() });

type Change = { itemId: string; kind: 'created' | 'updated' | 'done' | 'deleted' };
type User = Awaited<ReturnType<HostServices['users']>>[number];

interface State {
  pusher: SnapshotPusher;
  /** Names this boot: a client applies data from a new epoch even with a lower rev. */
  epoch: string;
  /**
   * One revision for all todo data (the items are shared between users, there is no per-user data to number
   * separately). THE RULE: raise it in the same synchronous step in which a change becomes visible (right after
   * the SQLite write), never before; snapshots read `{ epoch, rev }` before their first await.
   */
  rev: number;
  /** `<user>:<list>` -> the user's own order of item ids. Persisted in the store under `order:<user>:<list>`. */
  orders: Map<string, string[]>;
  /** Last published day summary per user, as JSON without the date: publish only when it changed. */
  summaries: Map<string, string>;
  /** The date of the last published non-empty summary per user. */
  summaryDates: Map<string, string>;
}

function createServer() {
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('todo: setup has not run');
    return state;
  };

  const stamp = (): { epoch: string; rev: number } => ({ epoch: need().epoch, rev: need().rev });
  /** Synchronous: call it right after the change it stands for is visible. */
  const bump = (): number => ++need().rev;
  /** Best effort: the in-memory value is already right; a failed write is logged. */
  const persistRev = async (host: HostServices, rev: number): Promise<void> => {
    try {
      await host.store.set(REV_KEY, rev);
    } catch (err) {
      host.log.error('todo: saving the revision failed', { err: String(err) });
    }
  };
  /** The IANA zone a user saved (UTC when unknown), read from `host.users()` on every call: no copy to go stale. */
  const zoneIn = (users: User[], userId: string | null | undefined): string => users.find((u) => u.id === userId)?.timeZone ?? 'UTC';
  const zoneOf = async (host: HostServices, userId: string | null | undefined): Promise<string> => zoneIn(await host.users(), userId);

  /** The caller's visible items with their stamp, read in one synchronous step. */
  const listOf = (host: HostServices, userId: string, zone: string): ItemList => {
    const s = need();
    const now = host.now();
    const bucketOf = bucketer(now, zone);
    const visible = visibleItems(host.store.db, userId);
    const progress = progressOf(visible);
    const items = sortItems(visible, bucketOf).map((i) => toWire(i, bucketOf(i), progress.get(i.id) ?? null));
    const order: ItemList['order'] = {};
    for (const list of LISTS) {
      const ids = s.orders.get(`${userId}:${list}`);
      if (!ids) continue;
      const seen = new Set(items.map((i) => i.id));
      const present = ids.filter((id) => seen.has(id));
      if (present.length > 0) order[list] = present;
    }
    return { ...stamp(), userId, items, order };
  };

  /** Rebuilds and pushes the snapshots (the pusher drops identical ones). */
  const pushAll = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const wait = <T>(p: Promise<T>): Promise<T> => (signal ? abortable(signal, p) : p);
    const s = need();
    const st = stamp(); // before the first await
    const [instances, users] = await wait(Promise.all([host.instances(), host.users()]));
    const now = host.now();
    const built = instances.map((inst) => ({ inst, snap: buildSnapshot(host.store.db, inst, st, users, now, zoneIn(users, inst.ownerId)) }));
    const live = new Set((await wait(host.instances())).map((i) => i.id));
    for (const { inst, snap } of built) if (live.has(inst.id)) s.pusher.push(inst.id, snap);
  };

  /** Publishes `todo.day.summary` for every user whose summary changed (an empty one only to clear a non-empty one). */
  const publishSummaries = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const s = need();
    const users: User[] = signal ? await abortable(signal, host.users()) : await host.users();
    const now = host.now();
    for (const u of users) {
      const summary: DaySummary = buildSummary(host.store.db, u.id, now, u.timeZone);
      const key = JSON.stringify({ overdue: summary.overdue, due: summary.due });
      const empty = summary.overdue === 0 && summary.due.length === 0;
      const previous = s.summaries.get(u.id) ?? JSON.stringify({ overdue: 0, due: [] });
      const newDay = !empty && s.summaryDates.get(u.id) !== summary.date;
      if (key === previous && !newDay) continue;
      s.summaries.set(u.id, key);
      if (empty) s.summaryDates.delete(u.id);
      else s.summaryDates.set(u.id, summary.date);
      publish(host, 'todo.day.summary', summary);
    }
  };

  const publish = <E extends EventName>(host: HostServices, name: E, payload: EventPayload<E>): void => {
    try {
      host.bus.publish(name, payload);
    } catch (err) {
      host.log.error('todo: publishing an event failed', { name, err: String(err) });
    }
  };

  /** After a visible change: events, snapshots, day summaries. Failures are logged, never thrown into the request. */
  const afterChange = async (host: HostServices, changes: Change[]): Promise<void> => {
    for (const c of changes) publish(host, 'todo.changed', c);
    publish(host, 'query.changed', { name: 'dated.items', source: 'todo' });
    try {
      await pushAll(host);
      await publishSummaries(host);
    } catch (err) {
      host.log.error('todo: refreshing snapshots failed', { err: String(err) });
    }
  };

  /**
   * The follow-up of a change whose revision the caller already raised (`bump()` right after the write, then the
   * answer is built, then this): persist the revision, publish, push.
   */
  const finish = async (host: HostServices, changes: Change[], rev: number): Promise<void> => {
    const saved = persistRev(host, rev); // started before any await so writes stay in bump order
    await afterChange(host, changes);
    await saved;
  };

  /**
   * The answer of a route that may have changed data: when it did, raise the revision and read the caller's list in
   * the same synchronous step (right after the write), then persist, publish and push.
   */
  const respond = async (host: HostServices, userId: string, zone: string, changes: Change[]): Promise<ItemList> => {
    if (changes.length === 0) return listOf(host, userId, zone);
    const rev = bump();
    const list = listOf(host, userId, zone);
    await finish(host, changes, rev);
    return list;
  };

  const resolveAssignee = async (
    host: HostServices,
    body: { assigneeId?: string | null | undefined; assigneeHandle?: string | null | undefined },
  ): Promise<string | null | undefined> => {
    if (body.assigneeHandle) {
      const handle = body.assigneeHandle.replace(/^@/, '').toLowerCase();
      const user = (await host.users()).find((u) => u.handle.toLowerCase() === handle);
      if (!user) throw new DashError('invalid', `unknown user @${handle}`);
      return user.id;
    }
    if (body.assigneeId === undefined || body.assigneeId === null) return body.assigneeId;
    if (!(await host.users()).some((u) => u.id === body.assigneeId)) throw new DashError('invalid', 'unknown assignee');
    return body.assigneeId;
  };

  /** Rotation members must be known users: 422 otherwise. */
  const checkRotation = async (host: HostServices, rotation: string[] | undefined): Promise<void> => {
    if (!rotation || rotation.length === 0) return;
    const known = new Set((await host.users()).map((u) => u.id));
    const stranger = rotation.find((id) => id !== '' && !known.has(id));
    if (stranger !== undefined) throw new DashError('invalid', 'unknown user in the rotation');
  };

  const applied = (a: Applied): Change => ({ itemId: a.item.id, kind: a.kind });

  return defineServer({
    manifest,
    migrations,

    async setup(host) {
      const orders = new Map<string, string[]>();
      for (const key of await host.store.keys(ORDER_PREFIX)) {
        const ids = await host.store.get<string[]>(key);
        if (Array.isArray(ids)) orders.set(key.slice(ORDER_PREFIX.length), ids);
      }
      const rev = await host.store.get<number>(REV_KEY);
      state = {
        pusher: createSnapshotPusher(host),
        epoch: newId(host.now()),
        rev: typeof rev === 'number' ? rev : 0,
        orders,
        summaries: new Map(),
        summaryDates: new Map(),
      };
    },

    answer: { 'dated.items': answerDated },

    jobs: {
      // Hourly, after every module is set up: hands the old shopping list to the basket. The first run records the open
      // rows, then hides them (a crash in between is finished by the next run); for 30 days every run re-sends them (the basket upserts by source key), so a basket that
      // was not ready at first loses nothing.
      handover: async ({ host }) => {
        const now = host.now();
        let rec = await host.store.get<{ ids: string[]; startedAt: string; hidden?: boolean }>(HANDOVER_KEY);
        if (!rec) {
          // Crash-safe order: the ids are recorded before anything is hidden, so a crash in between loses nothing
          // (the next run sees the record and finishes hiding).
          rec = { ids: openShoppingIds(host.store.db), startedAt: now.toISOString(), hidden: false };
          await host.store.set(HANDOVER_KEY, rec);
        }
        if (rec.hidden === false) {
          hideShopping(host.store.db, now);
          rec = { ...rec, hidden: true };
          await host.store.set(HANDOVER_KEY, rec);
          await persistRev(host, bump());
        }
        if (now.getTime() >= Date.parse(rec.startedAt) + HANDOVER_DAYS * 86_400_000) return;
        for (const req of handoverRequests(host.store.db, rec.ids)) publish(host, 'basket.add.request', req);
      },
      // Every 15 min: time moves buckets (tomorrow becomes today), so snapshots and day summaries are rebuilt even
      // when no data changed; old done items are dropped.
      rollover: async ({ host, signal }) => {
        const removed = purgeDone(host.store.db, host.now(), PURGE_DONE_DAYS);
        if (removed > 0) await abortable(signal, persistRev(host, bump()));
        await pushAll(host, signal);
        await publishSummaries(host, signal);
      },
    },

    on: {
      'todo.create.request': async (req, host) => {
        if (req.list === 'shopping') {
          const add = shoppingToBasket(req);
          if (add) publish(host, 'basket.add.request', add);
          return;
        }
        const res = applyCreateRequest(host.store.db, req, host.now(), await zoneOf(host, req.ownerId ?? req.assigneeId));
        if (res) await finish(host, [applied(res)], bump());
      },
      'todo.remove.request': async (req, host) => {
        const gone = applyRemoveRequest(host.store.db, req.sourceKey);
        if (gone.length > 0) await finish(host, gone.map((g) => ({ itemId: g.id, kind: 'deleted' as const })), bump());
        // Shopping items live in the basket now; a key that matched no todo item is forwarded there.
        else publish(host, 'basket.remove.request', { sourceKey: req.sourceKey });
      },
      // The publishing user's item; when the publisher is unknown, one private item per admin.
      'item.readLater': async (req, host) => {
        const users = await host.users();
        const named = users.find((u) => u.id === req.userId);
        const owners = (named ? [named] : users.filter((u) => u.role === 'admin')).map((u) => ({ id: u.id, timeZone: u.timeZone }));
        const res = applyReadLater(host.store.db, req, host.now(), owners);
        if (res.length > 0) await finish(host, res.map(applied), bump());
      },
    },

    onInstanceChange: async (kind, instance, host) => {
      const s = need();
      if (kind === 'removed') s.pusher.forget(instance.id);
      else await pushAll(host);
    },

    routes(r, host) {
      const db = host.store.db;

      r.get('/users', { level: 'view' }, async () => (await host.users()).map((u) => ({ id: u.id, name: u.name, handle: u.handle })));

      r.get('/items', { level: 'view', query: ListQuery }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const all = listOf(host, req.user.id, zone);
        const { list, show } = req.query;
        if (!list && show !== 'mine') return all;
        return {
          ...all,
          items: all.items.filter(
            (i) => (!list || i.list === list) && (show !== 'mine' || isMine({ assigneeId: i.assigneeId }, req.user.id)),
          ),
        };
      });

      r.post('/items', { level: 'edit', body: NewBody }, async (req) => {
        const b = req.body;
        if (b.list === 'shopping') throw new DashError('invalid', 'the shopping list moved to the basket');
        const zone = await zoneOf(host, req.user.id);
        const assigneeId = await resolveAssignee(host, b);
        await checkRotation(host, b.rotation);
        const patch: Patch = {
          icon: b.icon,
          note: b.note,
          qty: b.qty,
          due: b.due,
          visibility: b.visibility,
          url: b.url,
          repeatEvery: b.repeatEvery,
          repeatUnit: b.repeatUnit,
          rotation: b.rotation,
        };
        const item = createItem(
          db,
          { ...patch, list: b.list, title: b.title, ownerId: req.user.id, assigneeId, parentId: b.parentId },
          host.now(),
          zone,
        );
        return { ...(await respond(host, req.user.id, zone, [{ itemId: item.id, kind: 'created' }])), itemId: item.id };
      });

      r.patch('/items/:id', { level: 'edit', body: PatchBody }, async (req) => {
        const { version, assigneeHandle, ...rest } = req.body;
        const zone = await zoneOf(host, req.user.id);
        const assigneeId = await resolveAssignee(host, { assigneeId: rest.assigneeId, assigneeHandle });
        await checkRotation(host, rest.rotation);
        const patch: Patch = { ...stripUndefined(rest), ...(assigneeId === undefined ? {} : { assigneeId }) };
        const item = updateItem(db, req.params['id'] ?? '', req.user.id, version, patch, host.now(), zone);
        return respond(host, req.user.id, zone, [{ itemId: item.id, kind: 'updated' }]);
      });

      r.post('/items/:id/done', { level: 'edit', body: DoneBody }, async (req) => {
        const { version, done } = req.body;
        const zone = await zoneOf(host, req.user.id);
        const id = req.params['id'] ?? '';
        const changes: Change[] = [];
        if (done) {
          const res = completeItem(db, id, req.user.id, version, host.now(), zone);
          // Done on an already-done item changes nothing and reports nothing.
          if (res.item.version !== version) changes.push({ itemId: id, kind: 'done' });
          if (res.next) changes.push({ itemId: res.next.id, kind: 'created' });
        } else {
          const before = accessible(db, id, req.user.id);
          const res = reopenItem(db, id, req.user.id, version, host.now(), zone);
          if (before.done) changes.push({ itemId: res.item.id, kind: 'updated' });
          if (res.removedId !== null) changes.push({ itemId: res.removedId, kind: 'deleted' });
        }
        return respond(host, req.user.id, zone, changes);
      });

      // Flips done/open from the item's current state (the dated-items consumers hold no version).
      r.post('/items/:id/toggle', { level: 'edit' }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const id = req.params['id'] ?? '';
        const cur = accessible(db, id, req.user.id);
        const changes: Change[] = [];
        if (cur.done) {
          const res = reopenItem(db, id, req.user.id, cur.version, host.now(), zone);
          changes.push({ itemId: id, kind: 'updated' });
          if (res.removedId !== null) changes.push({ itemId: res.removedId, kind: 'deleted' });
        } else {
          const res = completeItem(db, id, req.user.id, cur.version, host.now(), zone);
          changes.push({ itemId: id, kind: 'done' });
          if (res.next) changes.push({ itemId: res.next.id, kind: 'created' });
        }
        const list = await respond(host, req.user.id, zone, changes);
        return list.items.find((i) => i.id === id) ?? wireOf(accessible(db, id, req.user.id), host.now(), zone);
      });

      r.delete('/items/:id', { level: 'edit', body: VersionBody, query: VersionQuery }, async (req) => {
        // ModuleApi.delete sends no body, so the version may come as `?version=`.
        const version = req.body?.version ?? req.query.version;
        if (version === undefined) throw new DashError('invalid', 'version is required');
        const zone = await zoneOf(host, req.user.id);
        const id = req.params['id'] ?? '';
        const children = childIds(db, id);
        const item = deleteItem(db, id, req.user.id, version, host.now(), zone);
        return respond(host, req.user.id, zone, [item.id, ...children].map((itemId) => ({ itemId, kind: 'deleted' as const })));
      });

      r.post('/items/clear-done', { level: 'edit', body: ClearBody }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const ids = clearDone(db, req.user.id, req.body.list, host.now());
        return respond(host, req.user.id, zone, ids.map((itemId) => ({ itemId, kind: 'deleted' as const })));
      });

      // The caller's own order of one list. It raises the rev (so the answer is newer than what the client holds) but
      // changes no snapshot content, so nothing is pushed.
      r.put('/order', { level: 'edit', body: OrderBody }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const seen = new Set(visibleItems(db, req.user.id).filter((i) => i.list === req.body.list).map((i) => i.id));
        const ids = [...new Set(req.body.ids)].filter((id) => seen.has(id));
        need().orders.set(`${req.user.id}:${req.body.list}`, ids);
        const rev = bump();
        const list = listOf(host, req.user.id, zone);
        const saved = persistRev(host, rev);
        await host.store.set(`${ORDER_PREFIX}${req.user.id}:${req.body.list}`, ids);
        await saved;
        return list;
      });
    },
  });
}

function stripUndefined<T extends object>(o: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> };
}

export default createServer();
