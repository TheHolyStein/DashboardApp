import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { type HabitList, type HabitView, type HeatDay, type Snapshot, type SnapshotHabit } from '../manifest.js';
import { ALL_DAYS, addDays, isScheduled, streak } from './streaks.js';
import { dayDiff, isDate, localDate } from './dates.js';

/** The heatmap covers 12 weeks. */
const HEAT_DAYS = 84;
/** A habit can be checked for today and the previous six days. */
const MAX_BACK_DAYS = 6;
const REV_KEY = 'rev';

const DateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Title = z.string().trim().min(1).max(60);
const Icon = z.string().trim().min(1).max(8);
/** Bit i = Monday-based weekday i; 0 would schedule nothing, so at least one day. */
const DaysMask = z.number().int().min(1).max(ALL_DAYS);

const NewHabit = z.object({ title: Title, icon: Icon.default('✔'), daysMask: DaysMask.default(ALL_DAYS) });
const PatchHabit = z
  .object({ title: Title.optional(), icon: Icon.optional(), daysMask: DaysMask.optional(), archived: z.boolean().optional() })
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'nothing to change');
const CheckBody = z.object({ date: DateText, done: z.boolean() });

interface HabitRow {
  id: string;
  title: string;
  icon: string;
  days_mask: number;
  archived: number;
}
interface CheckRow {
  habit_id: string;
  date: string;
}
interface State {
  pusher: SnapshotPusher;
  /** Names this boot: a client applies data from a new epoch even with a lower rev. */
  epoch: string;
  /** One revision for the module: raised right after each write, persisted best effort. */
  rev: number;
}
type User = Awaited<ReturnType<HostServices['users']>>[number];

// Per-host state (the snapshot pusher, the revision) lives in this closure and is created in `setup`, never at module scope.
function createServer() {
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('habits: setup has not run');
    return state;
  };

  const stamp = (): { epoch: string; rev: number } => ({ epoch: need().epoch, rev: need().rev });
  /** Synchronous: call it right after the write it stands for. */
  const bump = (): number => ++need().rev;
  /** Best effort: the in-memory revision is already right; a failed write is logged. */
  const persistRev = async (host: HostServices, rev: number): Promise<void> => {
    try {
      await host.store.set(REV_KEY, rev);
    } catch (err) {
      host.log.error('habits: saving the revision failed', { err: String(err) });
    }
  };
  /** The user's saved IANA zone, UTC when unset or unknown. Read per call, so nothing goes stale. */
  const zoneIn = (users: User[], userId: string): string => users.find((u) => u.id === userId)?.timeZone ?? 'UTC';
  const zoneOf = async (host: HostServices, userId: string): Promise<string> => zoneIn(await host.users(), userId);

  /** The owner's habits with their streaks and 12-week heatmap, read in one synchronous step. */
  const viewsOf = (db: HostServices['store']['db'], ownerId: string, today: string): HabitView[] => {
    const habits = db.all<HabitRow>('SELECT id, title, icon, days_mask, archived FROM m_habits_habits WHERE owner_id = ? ORDER BY id', [
      ownerId,
    ]);
    const checks = new Map<string, Set<string>>();
    const rows = db.all<CheckRow>(
      'SELECT c.habit_id, c.date FROM m_habits_checks c JOIN m_habits_habits h ON h.id = c.habit_id WHERE h.owner_id = ?',
      [ownerId],
    );
    for (const row of rows) {
      let set = checks.get(row.habit_id);
      if (!set) {
        set = new Set<string>();
        checks.set(row.habit_id, set);
      }
      set.add(row.date);
    }
    const from = addDays(today, -(HEAT_DAYS - 1));
    return habits.map((h) => {
      const done = checks.get(h.id) ?? new Set<string>();
      const { current, best } = streak(done, h.days_mask, today);
      const heatmap: HeatDay[] = [];
      for (let d = from; d <= today; d = addDays(d, 1)) {
        heatmap.push({ date: d, scheduled: isScheduled(h.days_mask, d), done: done.has(d) });
      }
      return {
        id: h.id,
        title: h.title,
        icon: h.icon,
        daysMask: h.days_mask,
        archived: h.archived === 1,
        doneToday: done.has(today),
        scheduledToday: isScheduled(h.days_mask, today),
        current,
        best,
        heatmap,
      };
    });
  };

  /** The caller's full list at the current stamp. Call it after the revision was raised. */
  const listOf = (host: HostServices, userId: string, zone: string): HabitList => {
    const today = localDate(host.now(), zone);
    return { ...stamp(), date: today, habits: viewsOf(host.store.db, userId, today) };
  };

  /** The snapshot for one owner: their live (not archived) habits, in their local date. Pure apart from the stamp. */
  const snapshotOf = (db: HostServices['store']['db'], ownerId: string, zone: string, now: Date, st: { epoch: string; rev: number }): Snapshot => {
    const today = localDate(now, zone);
    const habits: SnapshotHabit[] = viewsOf(db, ownerId, today)
      .filter((h) => !h.archived)
      .map((h) => ({
        id: h.id,
        title: h.title,
        icon: h.icon,
        doneToday: h.doneToday,
        scheduledToday: h.scheduledToday,
        current: h.current,
      }));
    return { epoch: st.epoch, rev: st.rev, date: today, habits };
  };

  /**
   * Pushes a fresh snapshot to every placed instance whose content changed (the pusher drops identical ones). The stamp
   * is read before the first await; the data right after the awaits. Content may be newer than the stamp, never older.
   */
  const pushAll = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const wait = <T>(p: Promise<T>): Promise<T> => (signal ? abortable(signal, p) : p);
    const s = need();
    const st = stamp();
    const [instances, users] = await wait(Promise.all([host.instances(), host.users()]));
    const now = host.now();
    const built = instances.map((inst) => ({
      inst,
      snap: snapshotOf(host.store.db, inst.ownerId, zoneIn(users, inst.ownerId), now, st),
    }));
    // An instance removed meanwhile is neither pushed to nor re-added to the pusher's memory.
    const live = new Set((await wait(host.instances())).map((i) => i.id));
    for (const { inst, snap } of built) if (live.has(inst.id)) s.pusher.push(inst.id, snap);
  };

  /** After a write: persist the revision and refresh snapshots. A failed refresh is logged, never thrown into the request. */
  const finish = async (host: HostServices, rev: number): Promise<void> => {
    const saved = persistRev(host, rev); // started before any await, so writes stay in revision order
    try {
      await pushAll(host);
    } catch (err) {
      host.log.error('habits: refreshing snapshots failed', { err: String(err) });
    }
    await saved;
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_habits_habits (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        icon TEXT NOT NULL,
        days_mask INTEGER NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX m_habits_habits_owner ON m_habits_habits (owner_id);
      CREATE TABLE m_habits_checks (
        habit_id TEXT NOT NULL,
        date TEXT NOT NULL,
        PRIMARY KEY (habit_id, date)
      );`,
      },
    ],

    async setup(host) {
      const rev = await host.store.get<number>(REV_KEY);
      state = {
        pusher: createSnapshotPusher(host),
        epoch: newId(host.now()),
        rev: typeof rev === 'number' ? rev : 0,
      };
    },

    jobs: {
      // Every 10 min: the owner's local date moves at their midnight, so snapshots are rebuilt. The pusher sends only
      // the snapshots whose content (the date included) changed.
      midnight: async ({ host, signal }) => {
        await pushAll(host, signal);
      },
    },

    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') need().pusher.forget(instance.id);
      else await pushAll(host);
    },

    routes(r, host) {
      const db = host.store.db;

      r.get('/habits', { level: 'view' }, async (req) => listOf(host, req.user.id, await zoneOf(host, req.user.id)));

      r.post('/habits', { level: 'edit', body: NewHabit }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const b = req.body;
        db.run('INSERT INTO m_habits_habits (id, owner_id, title, icon, days_mask, archived) VALUES (?, ?, ?, ?, ?, 0)', [
          newId(host.now()),
          req.user.id,
          b.title,
          b.icon,
          b.daysMask,
        ]);
        const rev = bump();
        const list = listOf(host, req.user.id, zone); // after the write and the revision bump
        await finish(host, rev);
        return list;
      });

      r.patch('/habits/:id', { level: 'edit', body: PatchHabit }, async (req) => {
        const id = req.params['id'] ?? '';
        const zone = await zoneOf(host, req.user.id);
        const owned = db.get<{ id: string }>('SELECT id FROM m_habits_habits WHERE id = ? AND owner_id = ?', [id, req.user.id]);
        if (!owned) throw new DashError('not_found', 'Not found');
        const b = req.body;
        db.run(
          'UPDATE m_habits_habits SET title = COALESCE(?, title), icon = COALESCE(?, icon), days_mask = COALESCE(?, days_mask), archived = COALESCE(?, archived) WHERE id = ?',
          [b.title ?? null, b.icon ?? null, b.daysMask ?? null, b.archived === undefined ? null : Number(b.archived), id],
        );
        const rev = bump();
        const list = listOf(host, req.user.id, zone);
        await finish(host, rev);
        return list;
      });

      r.put('/habits/:id/check', { level: 'edit', body: CheckBody }, async (req) => {
        const id = req.params['id'] ?? '';
        const zone = await zoneOf(host, req.user.id);
        const { date, done } = req.body;
        const today = localDate(host.now(), zone);
        if (!isDate(date)) throw new DashError('invalid', 'date is not a calendar date');
        const back = dayDiff(today, date);
        if (back < 0 || back > MAX_BACK_DAYS) throw new DashError('invalid', 'a check must be for today or one of the previous 6 days');
        const habit = db.get<{ archived: number }>('SELECT archived FROM m_habits_habits WHERE id = ? AND owner_id = ?', [id, req.user.id]);
        if (!habit) throw new DashError('not_found', 'Not found');
        if (habit.archived === 1) throw new DashError('invalid', 'an archived habit cannot be checked');
        if (done) db.run('INSERT OR IGNORE INTO m_habits_checks (habit_id, date) VALUES (?, ?)', [id, date]);
        else db.run('DELETE FROM m_habits_checks WHERE habit_id = ? AND date = ?', [id, date]);
        const rev = bump();
        const list = listOf(host, req.user.id, zone);
        await finish(host, rev);
        return list;
      });
    },
  });
}

export default createServer();
