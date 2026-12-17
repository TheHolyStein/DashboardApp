import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { type Entry, type GoalList, type GoalView, type Milestone, type Snapshot, type SnapshotGoal } from '../manifest.js';
import { dayDiff, isDate, localDate, paceOf, round2 } from './pace.js';

const MAX_AMOUNT = 1_000_000_000;
const MAX_MILESTONES = 20;
const MAX_GOALS = 100;
const MAX_ENTRIES = 2000;
/** The snapshot carries at most this many goals. */
const SNAPSHOT_GOALS = 12;

const DateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Amount = z.number().finite().gt(0).max(MAX_AMOUNT);
const MilestoneIn = z.object({ label: z.string().trim().min(1).max(60), at: Amount });
const Milestones = z.array(MilestoneIn).max(MAX_MILESTONES);

const NewGoal = z.object({
  title: z.string().trim().min(1).max(80),
  unit: z.string().trim().max(20).default(''),
  target: Amount,
  start: DateText.optional(),
  deadline: DateText,
  shared: z.boolean().default(false),
  milestones: Milestones.default([]),
});
const PatchGoal = z
  .object({
    title: z.string().trim().min(1).max(80).optional(),
    unit: z.string().trim().max(20).optional(),
    target: Amount.optional(),
    start: DateText.optional(),
    deadline: DateText.optional(),
    shared: z.boolean().optional(),
    milestones: Milestones.optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'nothing to change');
const NewEntry = z.object({
  amount: z.number().finite().min(-MAX_AMOUNT).max(MAX_AMOUNT).refine((n) => n !== 0, 'amount must not be 0'),
  note: z.string().trim().max(200).default(''),
  date: DateText.optional(),
});

interface GoalRow {
  id: string;
  owner_id: string;
  title: string;
  unit: string;
  target: number;
  start_date: string;
  deadline: string;
  shared: number;
}
interface MilestoneRow {
  id: string;
  goal_id: string;
  label: string;
  amount: number;
}
type User = Awaited<ReturnType<HostServices['users']>>[number];
type Db = HostServices['store']['db'];

const GOAL_COLS = 'id, owner_id, title, unit, target, start_date, deadline, shared';

/** The goals `userId` may see (own, plus shared by others) as views at `today`. Read in one synchronous step. */
export function viewsFor(db: Db, userId: string, today: string, names: Map<string, string>): GoalView[] {
  const rows = db.all<GoalRow>(`SELECT ${GOAL_COLS} FROM m_goals_goals WHERE owner_id = ? OR shared = 1`, [userId]);
  const sums = new Map<string, { sum: number; n: number }>();
  const visible = 'SELECT id FROM m_goals_goals WHERE owner_id = ? OR shared = 1';
  for (const s of db.all<{ goal_id: string; sum: number; n: number }>(
    `SELECT goal_id, SUM(amount) AS sum, COUNT(*) AS n FROM m_goals_entries WHERE goal_id IN (${visible}) GROUP BY goal_id`,
    [userId],
  ))
    sums.set(s.goal_id, { sum: s.sum, n: s.n });
  const marks = new Map<string, MilestoneRow[]>();
  for (const m of db.all<MilestoneRow>(
    `SELECT id, goal_id, label, amount FROM m_goals_milestones WHERE goal_id IN (${visible}) ORDER BY amount, id`,
    [userId],
  )) {
    const list = marks.get(m.goal_id) ?? [];
    list.push(m);
    marks.set(m.goal_id, list);
  }
  const views = rows.map((g): GoalView => {
    const agg = sums.get(g.id);
    const progress = round2(agg?.sum ?? 0);
    const pace = paceOf({ target: g.target, progress, start: g.start_date, deadline: g.deadline, today });
    const mine = g.owner_id === userId;
    const milestones: Milestone[] = (marks.get(g.id) ?? []).map((m) => ({
      id: m.id,
      label: m.label,
      at: m.amount,
      reached: progress >= m.amount,
    }));
    return {
      id: g.id,
      title: g.title,
      unit: g.unit,
      target: g.target,
      progress,
      ...pace,
      deadline: g.deadline,
      mine,
      ...(mine ? {} : { ownerName: names.get(g.owner_id) ?? '' }),
      start: g.start_date,
      shared: g.shared === 1,
      milestones,
      entryCount: agg?.n ?? 0,
    };
  });
  // Open goals first by nearest deadline, finished ones last.
  return views.sort((a, b) => Number(a.done) - Number(b.done) || a.deadline.localeCompare(b.deadline) || a.id.localeCompare(b.id));
}

const toSnapshotGoal = (g: GoalView): SnapshotGoal => ({
  id: g.id,
  title: g.title,
  unit: g.unit,
  target: g.target,
  progress: g.progress,
  percent: g.percent,
  expected: g.expected,
  delta: g.delta,
  done: g.done,
  deadline: g.deadline,
  mine: g.mine,
  ...(g.ownerName === undefined ? {} : { ownerName: g.ownerName }),
});

function createServer() {
  let pusher: SnapshotPusher | undefined;
  // Names this boot and counts writes: the owner's client refetches its list whenever the pair changes.
  let epoch = '';
  let rev = 0;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('goals: setup has not run');
    return pusher;
  };
  const zoneIn = (users: User[], userId: string): string => users.find((u) => u.id === userId)?.timeZone ?? 'UTC';
  const namesOf = (users: User[]): Map<string, string> => new Map(users.map((u) => [u.id, u.name]));

  /**
   * The pushed snapshot reaches every viewer of a shared page, so it holds only goals the owner marked shared, plus a
   * revision. The owner's own list (private goals included) comes from the caller-scoped GET /goals.
   */
  const snapshotOf = (db: Db, ownerId: string, users: User[], now: Date): Snapshot => {
    const today = localDate(now, zoneIn(users, ownerId));
    const goals = viewsFor(db, ownerId, today, namesOf(users))
      .filter((g) => g.mine && g.shared)
      .slice(0, SNAPSHOT_GOALS)
      .map(toSnapshotGoal);
    return { date: today, rev: `${epoch}:${rev}`, goals };
  };

  /** Rebuilds and pushes the snapshot of every placed instance; the pusher drops unchanged ones. */
  const pushAll = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const wait = <T>(p: Promise<T>): Promise<T> => (signal ? abortable(signal, p) : p);
    const [instances, users] = await wait(Promise.all([host.instances(), host.users()]));
    const now = host.now();
    const built = instances.map((inst) => ({ inst, snap: snapshotOf(host.store.db, inst.ownerId, users, now) }));
    const live = new Set((await wait(host.instances())).map((i) => i.id));
    for (const { inst, snap } of built) if (live.has(inst.id)) pusherOf().push(inst.id, snap);
  };

  const listOf = async (host: HostServices, userId: string): Promise<GoalList> => {
    const users = await host.users();
    const today = localDate(host.now(), zoneIn(users, userId));
    return { date: today, goals: viewsFor(host.store.db, userId, today, namesOf(users)) };
  };

  const afterWrite = async (host: HostServices, userId: string): Promise<GoalList> => {
    rev += 1;
    try {
      await pushAll(host);
    } catch (err) {
      host.log.error('goals: refreshing snapshots failed', { err: String(err) });
    }
    return listOf(host, userId);
  };

  const checkSpan = (start: string, deadline: string): void => {
    if (!isDate(start) || !isDate(deadline)) throw new DashError('invalid', 'start and deadline must be calendar dates');
    if (dayDiff(deadline, start) < 0) throw new DashError('invalid', 'the deadline must not be before the start');
  };
  const checkMilestones = (ms: { at: number }[], target: number): void => {
    if (ms.some((m) => m.at > target)) throw new DashError('invalid', 'a milestone must not exceed the target');
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_goals_goals (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        unit TEXT NOT NULL,
        target REAL NOT NULL,
        start_date TEXT NOT NULL,
        deadline TEXT NOT NULL,
        shared INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX m_goals_goals_owner ON m_goals_goals (owner_id);
      CREATE TABLE m_goals_milestones (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL,
        label TEXT NOT NULL,
        amount REAL NOT NULL
      );
      CREATE INDEX m_goals_milestones_goal ON m_goals_milestones (goal_id);
      CREATE TABLE m_goals_entries (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL,
        amount REAL NOT NULL,
        note TEXT NOT NULL,
        date TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX m_goals_entries_goal ON m_goals_entries (goal_id, date);`,
      },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
      epoch = newId(host.now());
    },

    jobs: {
      // Every 10 min: the local date moves at each owner's midnight, so the pace changes; the pusher sends only changes.
      midnight: async ({ host, signal }) => {
        await pushAll(host, signal);
      },
    },

    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') pusherOf().forget(instance.id);
      else await pushAll(host);
    },

    routes(r, host) {
      const db = host.store.db;
      const ownGoal = (id: string, userId: string): GoalRow => {
        const g = db.get<GoalRow>(`SELECT ${GOAL_COLS} FROM m_goals_goals WHERE id = ? AND owner_id = ?`, [id, userId]);
        if (!g) throw new DashError('not_found', 'Not found');
        return g;
      };
      const writeMilestones = (goalId: string, ms: { label: string; at: number }[]): void => {
        db.run('DELETE FROM m_goals_milestones WHERE goal_id = ?', [goalId]);
        for (const m of ms) {
          db.run('INSERT INTO m_goals_milestones (id, goal_id, label, amount) VALUES (?, ?, ?, ?)', [newId(host.now()), goalId, m.label, m.at]);
        }
      };

      r.get('/goals', { level: 'view' }, (req) => listOf(host, req.user.id));

      r.post('/goals', { level: 'edit', body: NewGoal }, async (req) => {
        const b = req.body;
        const users = await host.users();
        const start = b.start ?? localDate(host.now(), zoneIn(users, req.user.id));
        checkSpan(start, b.deadline);
        checkMilestones(b.milestones, b.target);
        const owned = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_goals_goals WHERE owner_id = ?', [req.user.id])?.n ?? 0;
        if (owned >= MAX_GOALS) throw new DashError('invalid', 'limit reached: goals', { limit: 'goals' });
        const id = newId(host.now());
        db.transaction(() => {
          db.run('INSERT INTO m_goals_goals (id, owner_id, title, unit, target, start_date, deadline, shared) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
            id,
            req.user.id,
            b.title,
            b.unit,
            b.target,
            start,
            b.deadline,
            Number(b.shared),
          ]);
          writeMilestones(id, b.milestones);
        });
        return afterWrite(host, req.user.id);
      });

      r.patch('/goals/:id', { level: 'edit', body: PatchGoal }, async (req) => {
        const g = ownGoal(req.params['id'] ?? '', req.user.id);
        const b = req.body;
        const next = {
          title: b.title ?? g.title,
          unit: b.unit ?? g.unit,
          target: b.target ?? g.target,
          start: b.start ?? g.start_date,
          deadline: b.deadline ?? g.deadline,
          shared: b.shared ?? g.shared === 1,
        };
        checkSpan(next.start, next.deadline);
        const kept = b.milestones ?? db.all<{ at: number }>('SELECT amount AS at FROM m_goals_milestones WHERE goal_id = ?', [g.id]);
        checkMilestones(kept, next.target);
        db.transaction(() => {
          db.run('UPDATE m_goals_goals SET title = ?, unit = ?, target = ?, start_date = ?, deadline = ?, shared = ? WHERE id = ?', [
            next.title,
            next.unit,
            next.target,
            next.start,
            next.deadline,
            Number(next.shared),
            g.id,
          ]);
          if (b.milestones) writeMilestones(g.id, b.milestones);
        });
        return afterWrite(host, req.user.id);
      });

      r.delete('/goals/:id', { level: 'edit' }, async (req) => {
        const g = ownGoal(req.params['id'] ?? '', req.user.id);
        db.transaction(() => {
          db.run('DELETE FROM m_goals_entries WHERE goal_id = ?', [g.id]);
          db.run('DELETE FROM m_goals_milestones WHERE goal_id = ?', [g.id]);
          db.run('DELETE FROM m_goals_goals WHERE id = ?', [g.id]);
        });
        await afterWrite(host, req.user.id);
        return undefined;
      });

      // History: the owner, or anyone for a goal that is shared. Anything else is 404.
      r.get('/goals/:id/entries', { level: 'view' }, (req) => {
        const id = req.params['id'] ?? '';
        const g = db.get<{ id: string }>('SELECT id FROM m_goals_goals WHERE id = ? AND (owner_id = ? OR shared = 1)', [id, req.user.id]);
        if (!g) throw new DashError('not_found', 'Not found');
        return db.all<Entry>('SELECT id, amount, note, date FROM m_goals_entries WHERE goal_id = ? ORDER BY date DESC, created_at DESC, id DESC LIMIT 200', [id]);
      });

      r.post('/goals/:id/entries', { level: 'edit', body: NewEntry }, async (req) => {
        const g = ownGoal(req.params['id'] ?? '', req.user.id);
        const count = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_goals_entries WHERE goal_id = ?', [g.id])?.n ?? 0;
        if (count >= MAX_ENTRIES) throw new DashError('invalid', 'limit reached: entries', { limit: 'entries' });
        const today = localDate(host.now(), zoneIn(await host.users(), req.user.id));
        const date = req.body.date ?? today;
        if (!isDate(date)) throw new DashError('invalid', 'date is not a calendar date');
        if (dayDiff(date, today) > 0) throw new DashError('invalid', 'an entry cannot be in the future');
        db.run('INSERT INTO m_goals_entries (id, goal_id, amount, note, date, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
          newId(host.now()),
          g.id,
          req.body.amount,
          req.body.note,
          date,
          host.now().toISOString(),
        ]);
        return afterWrite(host, req.user.id);
      });

      r.delete('/goals/:id/entries/:entryId', { level: 'edit' }, async (req) => {
        const g = ownGoal(req.params['id'] ?? '', req.user.id);
        const res = db.run('DELETE FROM m_goals_entries WHERE id = ? AND goal_id = ?', [req.params['entryId'] ?? '', g.id]);
        if (res.changes === 0) throw new DashError('not_found', 'Not found');
        await afterWrite(host, req.user.id);
        return undefined;
      });
    },
  });
}

export default createServer();
