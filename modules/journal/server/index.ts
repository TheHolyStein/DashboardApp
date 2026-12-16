import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, {
  GRATITUDE_MAX_CHARS,
  GRATITUDE_MAX_LINES,
  TEXT_MAX,
  type DaySummary,
  type Entry,
  type EntryAnswer,
  type EntryList,
  type ListItem,
  type Overview,
  type Snapshot,
} from '../manifest.js';
import { addDays, dayDiff, isDate, localDate } from './dates.js';
import { promptIndex, writingStreak } from './logic.js';

const PREVIEW_CHARS = 120;
const DateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Rating = z.number().int().min(1).max(5).nullable();
const PutEntry = z.object({
  mood: Rating.default(null),
  energy: Rating.default(null),
  gratitude: z.array(z.string().trim().max(GRATITUDE_MAX_CHARS)).max(GRATITUDE_MAX_LINES).default([]),
  text: z.string().max(TEXT_MAX).default(''),
});
const ListQuery = z.object({
  before: DateText.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

interface Row {
  date: string;
  mood: number | null;
  energy: number | null;
  gratitude: string;
  body: string;
  updated_at: string;
}
type Db = HostServices['store']['db'];
type User = Awaited<ReturnType<HostServices['users']>>[number];

const toEntry = (r: Row): Entry => ({
  date: r.date,
  mood: r.mood,
  energy: r.energy,
  gratitude: JSON.parse(r.gratitude) as string[],
  text: r.body,
  updatedAt: r.updated_at,
});

// Per-host state (the snapshot pusher) lives in this closure, created in `setup`, never at module scope.
function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('journal: setup has not run');
    return pusher;
  };
  const zoneIn = (users: User[], userId: string): string => users.find((u) => u.id === userId)?.timeZone ?? 'UTC';
  const zoneOf = async (host: HostServices, userId: string): Promise<string> => zoneIn(await host.users(), userId);

  /** The public snapshot of a local date: no entry data of any kind. */
  const snapshotOf = (date: string): Snapshot => ({ date, promptIndex: promptIndex(date) });

  const pushAll = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const wait = <T>(p: Promise<T>): Promise<T> => (signal ? abortable(signal, p) : p);
    const p = pusherOf();
    const [instances, users] = await wait(Promise.all([host.instances(), host.users()]));
    const now = host.now();
    for (const inst of instances) p.push(inst.id, snapshotOf(localDate(now, zoneIn(users, inst.ownerId))));
  };

  /** Every query filters by `owner_id`: one user can never read another's rows. */
  const entryOf = (db: Db, ownerId: string, date: string): Entry | null => {
    const row = db.get<Row>(
      'SELECT date, mood, energy, gratitude, body, updated_at FROM m_journal_entries WHERE owner_id = ? AND date = ?',
      [ownerId, date],
    );
    return row ? toEntry(row) : null;
  };

  const overviewOf = (db: Db, ownerId: string, today: string): Overview => {
    const from = addDays(today, -29);
    const rows = db.all<{ date: string; mood: number | null; energy: number | null }>(
      'SELECT date, mood, energy FROM m_journal_entries WHERE owner_id = ? AND date >= ? AND date <= ?',
      [ownerId, from, today],
    );
    const byDate = new Map(rows.map((r) => [r.date, r]));
    const chart: DaySummary[] = [];
    for (let d = from; d <= today; d = addDays(d, 1)) {
      const r = byDate.get(d);
      chart.push({ date: d, mood: r?.mood ?? null, energy: r?.energy ?? null });
    }
    const all = new Set(db.all<{ date: string }>('SELECT date FROM m_journal_entries WHERE owner_id = ?', [ownerId]).map((r) => r.date));
    const { current, best } = writingStreak(all, today);
    return {
      date: today,
      promptIndex: promptIndex(today),
      today: entryOf(db, ownerId, today),
      streak: current,
      best,
      week: chart.slice(-7).map(({ date, mood }) => ({ date, mood })),
      chart,
    };
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_journal_entries (
        owner_id TEXT NOT NULL,
        date TEXT NOT NULL,
        mood INTEGER,
        energy INTEGER,
        gratitude TEXT NOT NULL DEFAULT '[]',
        body TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, date)
      );`,
      },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
    },

    jobs: {
      // The owner's local date moves at their midnight; the pusher sends only snapshots whose content changed.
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
      const todayOf = async (userId: string): Promise<string> => localDate(host.now(), await zoneOf(host, userId));
      const checkDate = (date: string): void => {
        if (!isDate(date)) throw new DashError('invalid', 'date is not a calendar date');
      };

      r.get('/overview', { level: 'view' }, async (req) => overviewOf(db, req.user.id, await todayOf(req.user.id)));

      r.get('/entries', { level: 'view', query: ListQuery }, (req) => {
        const { before, limit } = req.query;
        const rows = db.all<Row>(
          `SELECT date, mood, energy, gratitude, body, updated_at FROM m_journal_entries
           WHERE owner_id = ? AND (? IS NULL OR date < ?) ORDER BY date DESC LIMIT ?`,
          [req.user.id, before ?? null, before ?? null, limit + 1],
        );
        const page = rows.slice(0, limit);
        const items: ListItem[] = page.map((row) => {
          const e = toEntry(row);
          const preview = (e.text || e.gratitude.join(' · ')).replace(/\s+/g, ' ').slice(0, PREVIEW_CHARS);
          return { date: e.date, mood: e.mood, energy: e.energy, preview };
        });
        const answer: EntryList = { items, next: rows.length > limit ? (page.at(-1)?.date ?? null) : null };
        return answer;
      });

      r.get('/entries/:date', { level: 'view' }, (req) => {
        const date = req.params['date'] ?? '';
        checkDate(date);
        const answer: EntryAnswer = { date, promptIndex: promptIndex(date), entry: entryOf(db, req.user.id, date) };
        return answer;
      });

      r.put('/entries/:date', { level: 'edit', body: PutEntry }, async (req) => {
        const date = req.params['date'] ?? '';
        checkDate(date);
        const today = await todayOf(req.user.id);
        if (dayDiff(date, today) > 0) throw new DashError('invalid', 'a future day cannot be written');
        const b = req.body;
        const gratitude = b.gratitude.filter((g) => g !== '');
        const empty = b.mood === null && b.energy === null && gratitude.length === 0 && b.text.trim() === '';
        if (empty) {
          db.run('DELETE FROM m_journal_entries WHERE owner_id = ? AND date = ?', [req.user.id, date]);
        } else {
          db.run(
            `INSERT INTO m_journal_entries (owner_id, date, mood, energy, gratitude, body, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (owner_id, date) DO UPDATE SET mood = excluded.mood, energy = excluded.energy,
               gratitude = excluded.gratitude, body = excluded.body, updated_at = excluded.updated_at`,
            [req.user.id, date, b.mood, b.energy, JSON.stringify(gratitude), b.text, host.now().toISOString()],
          );
        }
        const answer: EntryAnswer = { date, promptIndex: promptIndex(date), entry: entryOf(db, req.user.id, date) };
        return answer;
      });

      r.delete('/entries/:date', { level: 'edit' }, (req) => {
        const date = req.params['date'] ?? '';
        checkDate(date);
        db.run('DELETE FROM m_journal_entries WHERE owner_id = ? AND date = ?', [req.user.id, date]);
        return undefined;
      });
    },
  });
}

export default createServer();
