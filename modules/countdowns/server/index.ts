import { z } from 'zod';
import { DashError, ICON_KEYS, type HostServices, type ModuleDb } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { settings, type ItemList, type Snapshot } from '../manifest.js';
import {
  allItems,
  byNext,
  dayOf,
  deleteItem,
  getItem,
  insertItem,
  isDate,
  localHourAt,
  nextOccurrence,
  snapshotFor,
  updateItem,
  upsertBySource,
  visibleItems,
  wireOf,
  type Item,
} from './items.js';

const REMIND_HOUR = 8;
const REMIND_BEFORE_DAYS = [0, 7];
const REMINDED_KEY = 'reminded';
const REV_KEY = 'rev';
const Icon = z.enum(ICON_KEYS);

const DateField = z.string().refine(isDate, 'not a calendar date (YYYY-MM-DD)');
/** Countdowns default to a timer, birthdays to a calendar. */
const defaultIcon = (kind: 'countdown' | 'birthday'): string => (kind === 'birthday' ? 'calendar' : 'timer');
const NewItem = z.object({
  kind: z.enum(['countdown', 'birthday']),
  title: z.string().trim().min(1).max(80),
  icon: Icon.optional(),
  date: DateField,
  yearly: z.boolean().optional(),
  visibility: z.enum(['private', 'shared']).default('private'),
});
const PatchItem = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  icon: Icon.optional(),
  date: DateField.optional(),
  yearly: z.boolean().optional(),
  visibility: z.enum(['private', 'shared']).optional(),
});

type User = Awaited<ReturnType<HostServices['users']>>[number];

interface State {
  pusher: SnapshotPusher;
  /** Boot id; a restart always wins on the client, even with a lower rev. */
  epoch: string;
  /**
   * One revision for all countdown data (shared items reach every owner's snapshot, so there is no per-owner data to
   * number apart). Raised in the same synchronous step in which a change becomes visible, right after the write.
   */
  rev: number;
  /** Reminders already sent, key -> the day they were for. Pruned by the job and persisted in the store. */
  sent: Map<string, string>;
}

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// Per-host state (the snapshot pusher, the reminder ledger) lives in this closure and is created in `setup`.
function createServer() {
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('countdowns: setup has not run');
    return state;
  };

  const stamp = (): { epoch: string; rev: number } => ({ epoch: need().epoch, rev: need().rev });
  /** Synchronous: call it right after the change it stands for is visible; the value is saved best effort. */
  const bump = (host: HostServices): void => {
    const rev = ++need().rev;
    host.store.set(REV_KEY, rev).catch((err: unknown) => host.log.error('countdowns: saving the revision failed', { err: String(err) }));
  };

  const zoneOf = (users: User[], userId: string | null): string => users.find((u) => u.id === userId)?.timeZone ?? 'UTC';
  /** Household items (from requests) have no owner: they follow the first admin's zone. */
  const homeZoneOf = (users: User[]): string => users.find((u) => u.role === 'admin')?.timeZone ?? 'UTC';
  const zoneForItem = (users: User[], item: Item): string => (item.ownerId === null ? homeZoneOf(users) : zoneOf(users, item.ownerId));

  const settingsOf = (raw: unknown) => {
    const parsed = settings.safeParse(raw);
    return parsed.success ? parsed.data : settings.parse({});
  };

  /** Pushes each placed instance its snapshot, built from its owner's zone and settings. */
  const pushAll = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const wait = <T>(p: Promise<T>): Promise<T> => (signal ? abortable(signal, p) : p);
    const st = stamp(); // before the first await
    const [instances, users] = await wait(Promise.all([host.instances(), host.users()]));
    const now = host.now();
    const items = allItems(host.store.db); // one synchronous read
    for (const inst of instances) {
      const zone = zoneOf(users, inst.ownerId);
      const s = settingsOf(inst.settings);
      need().pusher.push(inst.id, { ...st, ...snapshotFor(items, { show: s.show, max: s.max }, dayOf(now, zone)) } satisfies Snapshot);
    }
  };

  /** Only the owner (or an admin, for household items) may change an item they can see. */
  const canEdit = (item: Item, userId: string, role: 'admin' | 'member'): boolean =>
    item.ownerId === null ? role === 'admin' : item.ownerId === userId;

  /** The item the caller may change: hidden ones are not found, visible ones they may not edit are forbidden. */
  const editableOrThrow = (db: ModuleDb, id: string, user: { id: string; role: 'admin' | 'member' }): Item => {
    const item = getItem(db, id);
    if (!item || (item.visibility !== 'shared' && item.ownerId !== user.id)) throw new DashError('not_found', 'Not found');
    if (!canEdit(item, user.id, user.role)) throw new DashError('forbidden', 'Not allowed');
    return item;
  };

  /** Birthdays lie in the past; one-off countdowns lie today or later. */
  const assertDateFits = (birthday: boolean, yearly: boolean, date: string, today: string): void => {
    if (birthday && date >= today) throw new DashError('invalid', 'a birthday must be in the past');
    if (!birthday && !yearly && date < today) throw new DashError('invalid', 'a countdown must be in the future');
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_countdowns_items (
        id TEXT PRIMARY KEY,
        owner_id TEXT,
        visibility TEXT NOT NULL CHECK (visibility IN ('private', 'shared')),
        kind TEXT NOT NULL CHECK (kind IN ('countdown', 'birthday')),
        title TEXT NOT NULL,
        icon TEXT NOT NULL,
        date TEXT NOT NULL,
        year_of_birth INTEGER,
        yearly INTEGER NOT NULL DEFAULT 0,
        source_key TEXT UNIQUE,
        created_at TEXT NOT NULL
      );
      CREATE INDEX m_countdowns_items_owner ON m_countdowns_items (owner_id, visibility);`,
      },
    ],
    async setup(host) {
      const saved = (await host.store.get<Record<string, string>>(REMINDED_KEY)) ?? {};
      const rev = await host.store.get<number>(REV_KEY);
      state = {
        pusher: createSnapshotPusher(host),
        epoch: newId(host.now()),
        rev: typeof rev === 'number' && Number.isInteger(rev) && rev >= 0 ? rev : 0,
        sent: new Map(Object.entries(saved)),
      };
    },

    jobs: {
      // Hourly: removes countdowns the day after they pass, sends birthday reminders at 08:00 local, rebuilds snapshots.
      refresh: async ({ host, signal }) => {
        const users = await abortable(signal, host.users());
        const now = host.now();
        const db = host.store.db;

        let removed = 0;
        db.transaction(() => {
          for (const item of allItems(db)) {
            if (item.kind === 'countdown' && !item.yearly && item.date < dayOf(now, zoneForItem(users, item))) {
              deleteItem(db, item.id);
              removed++;
            }
          }
        });
        if (removed > 0) bump(host);

        const sent = need().sent;
        const sizeBefore = sent.size;
        let sentChanged = false;
        for (const item of allItems(db)) {
          if (item.kind !== 'birthday') continue;
          const zone = zoneForItem(users, item);
          const today = dayOf(now, zone);
          if (localHourAt(now, zone) < REMIND_HOUR) continue;
          const occurrence = nextOccurrence(item, today);
          const turns = wireOf(item, item.ownerId ?? '', today).turns;
          for (const before of REMIND_BEFORE_DAYS) {
            if (addDays(occurrence, -before) !== today) continue;
            const key = `${item.id}:${occurrence}:${before}`;
            if (sent.has(key)) continue;
            sent.set(key, today);
            sentChanged = true;
            host.notify({
              level: 'info',
              title: before === 0 ? `Birthday today: ${item.title}` : `Birthday in ${before} days: ${item.title}`,
              titleKey: before === 0 ? 'm.countdowns.notify.today' : 'm.countdowns.notify.soon',
              vars: { title: item.title, days: before },
              ...(turns === null ? {} : { body: `Turns ${turns}`, bodyKey: 'm.countdowns.notify.turns' }),
              dedupeKey: key,
              ...(item.visibility === 'private' && item.ownerId ? { userIds: [item.ownerId] } : {}),
            });
          }
        }
        const keepFrom = addDays(dayOf(now, homeZoneOf(users)), -2);
        for (const [key, day] of sent) if (day < keepFrom) sent.delete(key);
        if (sent.size !== sizeBefore || sentChanged) await abortable(signal, host.store.set(REMINDED_KEY, Object.fromEntries(sent)));

        await pushAll(host, signal);
      },
    },

    on: {
      'countdown.request': async (req, host) => {
        const now = host.now();
        const users = await host.users();
        const date = isDate(req.at) ? req.at : Number.isNaN(Date.parse(req.at)) ? null : dayOf(new Date(req.at), homeZoneOf(users));
        if (date === null) {
          host.log.warn('countdowns: countdown.request with an unreadable time', { sourceKey: req.sourceKey });
          return;
        }
        upsertBySource(host.store.db, {
          id: newId(now),
          ownerId: null,
          visibility: 'shared',
          kind: 'countdown',
          title: req.title.trim().slice(0, 80) || 'Countdown',
          icon: 'timer',
          date,
          yearOfBirth: null,
          yearly: false,
          sourceKey: req.sourceKey,
          createdAt: now.toISOString(),
        });
        bump(host);
        await pushAll(host);
      },
    },

    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') need().pusher.forget(instance.id);
      else await pushAll(host);
    },

    routes(r, host) {
      const db = host.store.db;
      const todayFor = async (userId: string): Promise<{ zone: string; today: string }> => {
        const zone = zoneOf(await host.users(), userId);
        return { zone, today: dayOf(host.now(), zone) };
      };

      r.get('/items', { level: 'view' }, async (req): Promise<ItemList> => {
        const st = stamp(); // before the first await
        const { today } = await todayFor(req.user.id);
        const items = visibleItems(db, req.user.id)
          .map((i) => wireOf(i, req.user.id, today))
          .filter((w) => w.days >= 0)
          .sort(byNext);
        return { ...st, items };
      });

      r.post('/items', { level: 'edit', body: NewItem }, async (req) => {
        const b = req.body;
        const { today } = await todayFor(req.user.id);
        const birthday = b.kind === 'birthday';
        assertDateFits(birthday, b.yearly ?? false, b.date, today);
        const now = host.now();
        const id = newId(now);
        insertItem(db, {
          id,
          ownerId: req.user.id,
          visibility: b.visibility,
          kind: b.kind,
          title: b.title,
          icon: b.icon ?? defaultIcon(b.kind),
          date: b.date,
          yearOfBirth: birthday ? Number(b.date.slice(0, 4)) : null,
          yearly: birthday ? true : (b.yearly ?? false),
          sourceKey: null,
          createdAt: now.toISOString(),
        });
        bump(host);
        await pushAll(host);
        const item = getItem(db, id);
        if (!item) throw new DashError('upstream', 'the item was not saved');
        return { ...wireOf(item, req.user.id, today), ...stamp() };
      });

      r.patch('/items/:id', { level: 'edit', body: PatchItem }, async (req) => {
        const item = editableOrThrow(db, req.params['id'] ?? '', req.user);
        const b = req.body;
        const { today } = await todayFor(req.user.id);
        const date = b.date ?? item.date;
        const birthday = item.kind === 'birthday';
        const yearly = birthday ? true : (b.yearly ?? item.yearly);
        assertDateFits(birthday, yearly, date, today);
        updateItem(db, item.id, {
          title: b.title ?? item.title,
          icon: b.icon ?? item.icon,
          date,
          yearOfBirth: birthday ? Number(date.slice(0, 4)) : null,
          yearly,
          visibility: item.ownerId === null ? 'shared' : (b.visibility ?? item.visibility),
        });
        bump(host);
        await pushAll(host);
        const next = getItem(db, item.id);
        if (!next) throw new DashError('not_found', 'Not found');
        return { ...wireOf(next, req.user.id, today), ...stamp() };
      });

      r.delete('/items/:id', { level: 'edit' }, async (req) => {
        const item = editableOrThrow(db, req.params['id'] ?? '', req.user);
        deleteItem(db, item.id);
        bump(host);
        await pushAll(host);
        return undefined; // 204: the caller reloads the list, which is stamped
      });
    },
  });
}

export default createServer();
