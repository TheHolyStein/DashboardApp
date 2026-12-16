import { z } from 'zod';
import type { HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { DEFAULT_PREFS, type DayTotal, type EntryView, type Overview, type Prefs, type Snapshot } from '../manifest.js';
import { addDays, lastDates, localDate, localMinutes } from './dates.js';
import { isAwake, isBehind, slotOf } from './pace.js';
import { streak } from './streak.js';

const REV_KEY = 'rev';
/** Days of totals read for the streak (its upper bound) and shown as history. */
const STREAK_DAYS = 366;
const HISTORY_DAYS = 30;
const CHART_DAYS = 7;
const MAX_ENTRY_ML = 3000;

const Amount = z.object({ ml: z.number().int().min(1).max(MAX_ENTRY_ML) });
const Size = z.number().int().min(10).max(2000);
const PrefsBody = z
  .object({
    goalMl: z.number().int().min(250).max(10_000),
    sizes: z.array(Size).min(1).max(5),
    reminders: z.object({
      enabled: z.boolean(),
      wakeHour: z.number().int().min(0).max(23),
      sleepHour: z.number().int().min(1).max(24),
      everyMin: z.number().int().min(15).max(720),
    }),
  })
  .refine((p) => p.reminders.wakeHour < p.reminders.sleepHour, { message: 'wake must be before sleep', path: ['reminders', 'sleepHour'] });

interface PrefsRow {
  prefs_json: string;
  last_reminded_at: string | null;
}
interface SumRow {
  day: string;
  ml: number;
}
interface EntryRow {
  id: string;
  at: string;
  ml: number;
}
type Db = HostServices['store']['db'];
type User = Awaited<ReturnType<HostServices['users']>>[number];
type Stamp = { epoch: string; rev: number };

interface State {
  pusher: SnapshotPusher;
  epoch: string;
  rev: number;
}

/** The stored prefs, or the defaults when absent or unreadable. */
export function parsePrefs(json: string | undefined): Prefs {
  if (!json) return DEFAULT_PREFS;
  try {
    const parsed = PrefsBody.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

// Per-host state (the snapshot pusher, the revision) lives in this closure and is created in `setup`, never at module scope.
function createServer() {
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('water: setup has not run');
    return state;
  };
  const stamp = (): Stamp => ({ epoch: need().epoch, rev: need().rev });
  const bump = (): number => ++need().rev;
  const persistRev = async (host: HostServices, rev: number): Promise<void> => {
    try {
      await host.store.set(REV_KEY, rev);
    } catch (err) {
      host.log.error('water: saving the revision failed', { err: String(err) });
    }
  };
  const zoneIn = (users: User[], userId: string): string => users.find((u) => u.id === userId)?.timeZone ?? 'UTC';
  const zoneOf = async (host: HostServices, userId: string): Promise<string> => zoneIn(await host.users(), userId);

  const prefsOf = (db: Db, userId: string): Prefs =>
    parsePrefs(db.get<PrefsRow>('SELECT prefs_json, last_reminded_at FROM m_water_prefs WHERE user_id = ?', [userId])?.prefs_json);

  /** The owner's overview, read in one synchronous step. */
  const overviewOf = (db: Db, userId: string, zone: string, now: Date, st: Stamp): Overview => {
    const today = localDate(now, zone);
    const prefs = prefsOf(db, userId);
    const rows = db.all<SumRow>(
      'SELECT day, SUM(ml) AS ml FROM m_water_entries WHERE user_id = ? AND day >= ? AND day <= ? GROUP BY day',
      [userId, addDays(today, -(STREAK_DAYS - 1)), today],
    );
    const totals = new Map(rows.map((r) => [r.day, r.ml]));
    const total = (d: string): DayTotal => ({ date: d, ml: totals.get(d) ?? 0 });
    const entries = db
      .all<EntryRow>('SELECT id, at, ml FROM m_water_entries WHERE user_id = ? AND day = ? ORDER BY at, rowid', [userId, today])
      .map((e): EntryView => ({ id: e.id, at: e.at, ml: e.ml }));
    return {
      ...st,
      date: today,
      goalMl: prefs.goalMl,
      totalMl: totals.get(today) ?? 0,
      sizes: prefs.sizes,
      streak: streak(totals, prefs.goalMl, today),
      canUndo: entries.length > 0,
      days: lastDates(today, CHART_DAYS).map(total),
      prefs,
      history: lastDates(today, HISTORY_DAYS).map(total),
      entries,
    };
  };

  /** The tile's slice of an overview. Private fields (prefs, entries, history) never go into a snapshot. */
  const snapshotOf = (o: Overview): Snapshot => ({
    epoch: o.epoch,
    rev: o.rev,
    date: o.date,
    goalMl: o.goalMl,
    totalMl: o.totalMl,
    sizes: o.sizes,
    streak: o.streak,
    canUndo: o.canUndo,
    days: o.days,
  });

  /** Pushes each placed instance its owner's snapshot (the pusher drops identical ones). Stamp read before the awaits. */
  const pushAll = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const wait = <T>(p: Promise<T>): Promise<T> => (signal ? abortable(signal, p) : p);
    const s = need();
    const st = stamp();
    const [instances, users] = await wait(Promise.all([host.instances(), host.users()]));
    const now = host.now();
    const built = instances.map((inst) => ({
      inst,
      snap: snapshotOf(overviewOf(host.store.db, inst.ownerId, zoneIn(users, inst.ownerId), now, st)),
    }));
    const live = new Set((await wait(host.instances())).map((i) => i.id));
    for (const { inst, snap } of built) if (live.has(inst.id)) s.pusher.push(inst.id, snap);
  };

  /** Call synchronously right after a write: raise the revision, read the caller's overview, persist, refresh pushes. */
  const afterWrite = async (host: HostServices, userId: string, zone: string): Promise<Overview> => {
    const rev = bump();
    const overview = overviewOf(host.store.db, userId, zone, host.now(), stamp());
    const saved = persistRev(host, rev);
    try {
      await pushAll(host);
    } catch (err) {
      host.log.error('water: refreshing snapshots failed', { err: String(err) });
    }
    await saved;
    return overview;
  };

  /** Notifies users who are behind pace, at most every `everyMin` minutes; deduped per (day, slot). */
  const remind = (host: HostServices, users: User[]): void => {
    const db = host.store.db;
    const now = host.now();
    const rows = db.all<PrefsRow & { user_id: string }>('SELECT user_id, prefs_json, last_reminded_at FROM m_water_prefs');
    for (const row of rows) {
      const prefs = parsePrefs(row.prefs_json);
      const r = prefs.reminders;
      if (!r.enabled) continue;
      const zone = zoneIn(users, row.user_id);
      const nowMin = localMinutes(now, zone);
      const window = { wakeMin: r.wakeHour * 60, sleepMin: r.sleepHour * 60 };
      if (!isAwake(window, nowMin)) continue;
      const today = localDate(now, zone);
      const total =
        db.get<{ ml: number | null }>('SELECT SUM(ml) AS ml FROM m_water_entries WHERE user_id = ? AND day = ?', [row.user_id, today])?.ml ?? 0;
      if (!isBehind(total, prefs.goalMl, window, nowMin)) continue;
      if (row.last_reminded_at && now.getTime() - Date.parse(row.last_reminded_at) < r.everyMin * 60_000) continue;
      db.run('UPDATE m_water_prefs SET last_reminded_at = ? WHERE user_id = ?', [now.toISOString(), row.user_id]);
      host.notify({
        level: 'info',
        title: 'Time for some water',
        titleKey: 'm.water.notify.title',
        body: 'You are behind your daily water goal.',
        bodyKey: 'm.water.notify.body',
        userIds: [row.user_id],
        dedupeKey: `water:${row.user_id}:${today}:${slotOf(window, nowMin, r.everyMin)}`,
      });
    }
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_water_entries (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        day TEXT NOT NULL,
        at TEXT NOT NULL,
        ml INTEGER NOT NULL
      );
      CREATE INDEX m_water_entries_user_day ON m_water_entries (user_id, day);
      CREATE TABLE m_water_prefs (
        user_id TEXT PRIMARY KEY,
        prefs_json TEXT NOT NULL,
        last_reminded_at TEXT
      );`,
      },
    ],

    async setup(host) {
      const rev = await host.store.get<number>(REV_KEY);
      state = { pusher: createSnapshotPusher(host), epoch: newId(host.now()), rev: typeof rev === 'number' ? rev : 0 };
    },

    jobs: {
      // Every 5 min: reminders for users behind pace, and a rebuild of snapshots (the local date moves at midnight).
      tick: async ({ host, signal }) => {
        remind(host, await abortable(signal, host.users()));
        await pushAll(host, signal);
      },
    },

    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') need().pusher.forget(instance.id);
      else await pushAll(host);
    },

    routes(r, host) {
      const db = host.store.db;

      r.get('/overview', { level: 'view' }, async (req) =>
        overviewOf(db, req.user.id, await zoneOf(host, req.user.id), host.now(), stamp()),
      );

      r.post('/entries', { level: 'edit', body: Amount }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const now = host.now();
        db.run('INSERT INTO m_water_entries (id, user_id, day, at, ml) VALUES (?, ?, ?, ?, ?)', [
          newId(now),
          req.user.id,
          localDate(now, zone),
          now.toISOString(),
          req.body.ml,
        ]);
        return afterWrite(host, req.user.id, zone);
      });

      // Undo: removes the newest entry of the caller's today; nothing to undo is not an error.
      r.delete('/entries/last', { level: 'edit' }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const today = localDate(host.now(), zone);
        const last = db.get<{ id: string }>(
          'SELECT id FROM m_water_entries WHERE user_id = ? AND day = ? ORDER BY at DESC, rowid DESC LIMIT 1',
          [req.user.id, today],
        );
        if (last) db.run('DELETE FROM m_water_entries WHERE id = ? AND user_id = ?', [last.id, req.user.id]);
        return afterWrite(host, req.user.id, zone);
      });

      r.put('/prefs', { level: 'edit', body: PrefsBody }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        db.run(
          `INSERT INTO m_water_prefs (user_id, prefs_json, last_reminded_at) VALUES (?, ?, NULL)
           ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json`,
          [req.user.id, JSON.stringify(req.body)],
        );
        return afterWrite(host, req.user.id, zone);
      });
    },
  });
}

export default createServer();
