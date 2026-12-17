import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { type HistoryList, type Snapshot, type TaskList, type Unit, type WireHistory, type WireTask } from '../manifest.js';
import { addInterval, daysBetween, isDate, localDate, localHour, localMidnightUtc } from './dates.js';

const UNITS = ['day', 'week', 'month', 'year'] as const;
const NOTIFIED_KEY = 'notified';
const REMIND_HOUR = 8;
const SNAPSHOT_TASKS = 12;

const DateStr = z.string().refine(isDate, 'Not a valid date (YYYY-MM-DD)');
const Every = z.number().int().min(1).max(365);
const Fields = {
  title: z.string().trim().min(1).max(80),
  area: z.string().trim().min(1).max(40),
  every: Every,
  unit: z.enum(UNITS),
  lastDone: DateStr,
  remindDays: z.number().int().min(0).max(90).nullable(),
  notes: z.string().trim().max(1000),
};
const yearOk = (v: { every?: number | undefined; unit?: Unit | undefined }): boolean => v.unit !== 'year' || v.every === undefined || v.every <= 50;
const NewTask = z
  .object({
    title: Fields.title,
    area: Fields.area.default('home'),
    every: Fields.every,
    unit: Fields.unit,
    lastDone: Fields.lastDone.optional(),
    remindDays: Fields.remindDays.optional(),
    notes: Fields.notes.default(''),
  })
  .refine(yearOk, { message: 'At most 50 years' });
const PatchTask = z
  .object({
    title: Fields.title.optional(),
    area: Fields.area.optional(),
    every: Fields.every.optional(),
    unit: Fields.unit.optional(),
    lastDone: Fields.lastDone.optional(),
    remindDays: Fields.remindDays.optional(),
    notes: Fields.notes.optional(),
  })
  .refine(yearOk, { message: 'At most 50 years' });
const DoneBody = z.object({
  doneOn: DateStr.optional(),
  note: z.string().trim().max(500).default(''),
  costCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
});

interface TaskRow {
  id: string;
  title: string;
  area: string;
  every: number;
  unit: Unit;
  last_done: string;
  base_done: string;
  remind_days: number | null;
  notes: string;
  created_at: string;
  created_by: string | null;
}
interface HistoryRow {
  id: string;
  task_id: string;
  done_on: string;
  done_by: string | null;
  note: string;
  cost_cents: number | null;
}

type User = Awaited<ReturnType<HostServices['users']>>[number];
const zoneOf = (users: User[], userId: string): string => users.find((u) => u.id === userId)?.timeZone ?? 'UTC';
const homeZoneOf = (users: User[]): string => users.find((u) => u.role === 'admin')?.timeZone ?? users[0]?.timeZone ?? 'UTC';
const nextDue = (r: TaskRow): string => addInterval(r.last_done, r.every, r.unit);
const byDue = (a: TaskRow, b: TaskRow): number => nextDue(a).localeCompare(nextDue(b)) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  const allTasks = (host: HostServices): TaskRow[] =>
    host.store.db
      .all<TaskRow>('SELECT id, title, area, every, unit, last_done, base_done, remind_days, notes, created_at, created_by FROM m_maintenance_tasks')
      .sort(byDue);
  const taskById = (host: HostServices, id: string | undefined): TaskRow => {
    const row = host.store.db.get<TaskRow>(
      'SELECT id, title, area, every, unit, last_done, base_done, remind_days, notes, created_at, created_by FROM m_maintenance_tasks WHERE id = ?',
      [id ?? ''],
    );
    if (!row) throw new DashError('not_found', 'Not found');
    return row;
  };

  const snapshotOf = (host: HostServices): Snapshot => {
    const rows = allTasks(host);
    return {
      total: rows.length,
      tasks: rows.slice(0, SNAPSHOT_TASKS).map((r) => ({ id: r.id, title: r.title, area: r.area, nextDue: nextDue(r) })),
    };
  };

  const pushAll = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const instances = await (signal ? abortable(signal, host.instances()) : host.instances());
    if (instances.length === 0) return;
    const data = snapshotOf(host);
    for (const inst of instances) pusherOf().push(inst.id, data);
  };

  const listFor = async (host: HostServices, userId: string): Promise<TaskList> => {
    const today = localDate(host.now(), zoneOf(await host.users(), userId));
    const tasks: WireTask[] = allTasks(host).map((r) => ({
      id: r.id,
      title: r.title,
      area: r.area,
      every: r.every,
      unit: r.unit,
      lastDone: r.last_done,
      nextDue: nextDue(r),
      remindDays: r.remind_days,
      notes: r.notes,
      days: daysBetween(today, nextDue(r)),
    }));
    return { today, tasks };
  };

  const changed = async (host: HostServices, userId: string): Promise<TaskList> => {
    host.bus.publish('query.changed', { name: 'dated.items', source: 'maintenance' });
    await pushAll(host);
    return listFor(host, userId);
  };

  const todayFor = async (host: HostServices, userId: string): Promise<string> => localDate(host.now(), zoneOf(await host.users(), userId));

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_maintenance_tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        area TEXT NOT NULL,
        every INTEGER NOT NULL,
        unit TEXT NOT NULL,
        last_done TEXT NOT NULL,
        base_done TEXT NOT NULL,
        remind_days INTEGER,
        notes TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by TEXT
      );
      CREATE TABLE m_maintenance_history (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        done_on TEXT NOT NULL,
        done_by TEXT,
        note TEXT NOT NULL,
        cost_cents INTEGER,
        created_at TEXT NOT NULL
      );
      CREATE INDEX m_maintenance_history_task ON m_maintenance_history (task_id, done_on);`,
      },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
    },

    jobs: {
      // Hourly: push fresh snapshots and send each reminder once per task + due date (persisted in `notified`).
      remind: async ({ host, signal }) => {
        const now = host.now();
        const users = await abortable(signal, host.users());
        const zone = homeZoneOf(users);
        if (localHour(now, zone) >= REMIND_HOUR) {
          const today = localDate(now, zone);
          const saved = (await abortable(signal, host.store.get<Record<string, string>>(NOTIFIED_KEY))) ?? {};
          const sent = new Map(Object.entries(saved));
          const sizeBefore = sent.size;
          let dirty = false;
          const live = new Set<string>();
          for (const row of allTasks(host)) {
            const due = nextDue(row);
            live.add(`${row.id}:${due}`);
            const days = daysBetween(today, due);
            if (days <= 0) {
              const key = `${row.id}:${due}:due`;
              if (sent.has(key)) continue;
              sent.set(key, today);
              dirty = true;
              host.notify({
                level: days < 0 ? 'warn' : 'info',
                title: days === 0 ? `Due today: ${row.title}` : `Overdue: ${row.title}`,
                titleKey: days === 0 ? 'm.maintenance.notify.today' : 'm.maintenance.notify.overdue',
                vars: { title: row.title, days: -days },
                dedupeKey: key,
              });
            } else if (row.remind_days !== null && row.remind_days > 0 && days <= row.remind_days) {
              const key = `${row.id}:${due}:soon`;
              if (sent.has(key)) continue;
              sent.set(key, today);
              dirty = true;
              host.notify({
                level: 'info',
                title: `Due in ${days} days: ${row.title}`,
                titleKey: 'm.maintenance.notify.soon',
                vars: { title: row.title, days },
                dedupeKey: key,
              });
            }
          }
          for (const key of sent.keys()) {
            const parts = key.split(':');
            if (!live.has(`${parts[0]}:${parts[1]}`)) sent.delete(key);
          }
          if (dirty || sent.size !== sizeBefore) await abortable(signal, host.store.set(NOTIFIED_KEY, Object.fromEntries(sent)));
        }
        await pushAll(host, signal);
      },
    },

    answer: {
      'dated.items': async (ctx, args, host) => {
        const from = Date.parse(args.from);
        const to = Date.parse(args.to);
        const zone = zoneOf(await host.users(), ctx.userId);
        const out = [];
        for (const row of allTasks(host)) {
          const due = nextDue(row);
          const start = localMidnightUtc(due, zone);
          if (start.getTime() < from || start.getTime() >= to) continue;
          out.push({
            id: row.id,
            kind: 'maintenance',
            title: row.title,
            start: start.toISOString(),
            end: null,
            allDay: true,
            icon: 'settings',
            color: null,
            done: null,
            createdBy: null,
            creatorLabel: null,
            href: `?p=calendar&pp.view=day&pp.date=${due}`,
            toggleUrl: null,
          });
        }
        return out;
      },
    },

    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') pusherOf().forget(instance.id);
      else await pushAll(host);
    },

    routes(r, host) {
      r.get('/tasks', { level: 'view' }, (req) => listFor(host, req.user.id));

      r.post('/tasks', { level: 'edit', body: NewTask }, async (req) => {
        const today = await todayFor(host, req.user.id);
        const lastDone = req.body.lastDone ?? today;
        if (lastDone > today) throw new DashError('invalid', 'Last done date is in the future');
        const now = host.now().toISOString();
        host.store.db.run(
          'INSERT INTO m_maintenance_tasks (id, title, area, every, unit, last_done, base_done, remind_days, notes, created_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          [newId(host.now()), req.body.title, req.body.area, req.body.every, req.body.unit, lastDone, lastDone, req.body.remindDays ?? null, req.body.notes, now, req.user.id],
        );
        return changed(host, req.user.id);
      });

      r.patch('/tasks/:id', { level: 'edit', body: PatchTask }, async (req) => {
        const today = await todayFor(host, req.user.id);
        const row = taskById(host, req.params['id']); // read after the await: no stale row
        const b = req.body;
        const every = b.every ?? row.every;
        const unit = b.unit ?? row.unit;
        if (unit === 'year' && every > 50) throw new DashError('invalid', 'At most 50 years');
        const lastDone = b.lastDone ?? row.last_done;
        if (b.lastDone !== undefined && b.lastDone > today) throw new DashError('invalid', 'Last done date is in the future');
        host.store.db.run(
          'UPDATE m_maintenance_tasks SET title=?, area=?, every=?, unit=?, last_done=?, base_done=?, remind_days=?, notes=? WHERE id=?',
          [
            b.title ?? row.title,
            b.area ?? row.area,
            every,
            unit,
            lastDone,
            b.lastDone === undefined ? row.base_done : b.lastDone,
            b.remindDays === undefined ? row.remind_days : b.remindDays,
            b.notes ?? row.notes,
            row.id,
          ],
        );
        return changed(host, req.user.id);
      });

      r.delete('/tasks/:id', { level: 'edit' }, async (req) => {
        const row = taskById(host, req.params['id']);
        host.store.db.transaction(() => {
          host.store.db.run('DELETE FROM m_maintenance_history WHERE task_id = ?', [row.id]);
          host.store.db.run('DELETE FROM m_maintenance_tasks WHERE id = ?', [row.id]);
        });
        await changed(host, req.user.id);
        return undefined;
      });

      r.post('/tasks/:id/done', { level: 'edit', body: DoneBody }, async (req) => {
        const today = await todayFor(host, req.user.id);
        const row = taskById(host, req.params['id']);
        const doneOn = req.body.doneOn ?? today;
        if (doneOn > today) throw new DashError('invalid', 'Done date is in the future');
        host.store.db.transaction(() => {
          host.store.db.run('INSERT INTO m_maintenance_history (id, task_id, done_on, done_by, note, cost_cents, created_at) VALUES (?,?,?,?,?,?,?)', [
            newId(host.now()),
            row.id,
            doneOn,
            req.user.id,
            req.body.note,
            req.body.costCents ?? null,
            host.now().toISOString(),
          ]);
          host.store.db.run('UPDATE m_maintenance_tasks SET last_done = MAX(last_done, ?) WHERE id = ?', [doneOn, row.id]);
        });
        return changed(host, req.user.id);
      });

      r.get('/tasks/:id/history', { level: 'view' }, async (req): Promise<HistoryList> => {
        const row = taskById(host, req.params['id']);
        const users = await host.users();
        const rows = host.store.db.all<HistoryRow>(
          'SELECT id, task_id, done_on, done_by, note, cost_cents FROM m_maintenance_history WHERE task_id = ? ORDER BY done_on DESC, created_at DESC, id DESC',
          [row.id],
        );
        const entries: WireHistory[] = rows.map((h) => ({
          id: h.id,
          doneOn: h.done_on,
          doneBy: users.find((u) => u.id === h.done_by)?.name ?? null,
          note: h.note,
          costCents: h.cost_cents,
        }));
        const perYear = new Map<number, { cents: number; count: number }>();
        for (const h of rows) {
          if (h.cost_cents === null) continue;
          const year = Number(h.done_on.slice(0, 4));
          const acc = perYear.get(year) ?? { cents: 0, count: 0 };
          acc.cents += h.cost_cents;
          acc.count += 1;
          perYear.set(year, acc);
        }
        const years = [...perYear.entries()].sort((a, b) => b[0] - a[0]).map(([year, v]) => ({ year, cents: v.cents, count: v.count }));
        return { entries, years };
      });

      r.delete('/history/:id', { level: 'edit' }, async (req) => {
        const h = host.store.db.get<HistoryRow>('SELECT id, task_id, done_on, done_by, note, cost_cents FROM m_maintenance_history WHERE id = ?', [req.params['id'] ?? '']);
        if (!h) throw new DashError('not_found', 'Not found');
        host.store.db.transaction(() => {
          host.store.db.run('DELETE FROM m_maintenance_history WHERE id = ?', [h.id]);
          // The effective last done is the newest remaining entry, or the date the task was created/edited with.
          host.store.db.run(
            'UPDATE m_maintenance_tasks SET last_done = MAX(base_done, COALESCE((SELECT MAX(done_on) FROM m_maintenance_history WHERE task_id = ?), base_done)) WHERE id = ?',
            [h.task_id, h.task_id],
          );
        });
        await changed(host, req.user.id);
        return undefined;
      });
    },
  });
}

export default createServer();
