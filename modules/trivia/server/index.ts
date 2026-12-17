import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, { type Config, type Difficulty, type HistoryItem, type Mine, type ScoreRow, type Snapshot } from '../manifest.js';
import { BUNDLED } from './bundled.js';
import { addDays, dayNumber, localDay, hash32, shuffleWith, streak } from './day.js';
import { plain } from './text.js';

const Answer = z.object({ qid: z.string().min(1).max(16), choice: z.number().int().min(0).max(3) });

/** Random source in [0,1) from the OS CSPRNG; tests inject their own. */
export type Rand = () => number;
const secureRand: Rand = () => randomInt(0, 2 ** 32) / 2 ** 32;
const RETRY_MS = 3_600_000;

/** Identifies the question exactly as shown (date, text, choice order); changes when the question is swapped. */
export const qidOf = (r: { date: string; question: string; choices: string }): string => hash32(`${r.date}|${r.question}|${r.choices}`).toString(16);

const Api = z.object({
  response_code: z.literal(0),
  results: z
    .array(
      z.object({
        category: z.string(),
        type: z.literal('multiple'),
        difficulty: z.enum(['easy', 'medium', 'hard']),
        question: z.string(),
        correct_answer: z.string(),
        incorrect_answers: z.array(z.string()).length(3),
      }),
    )
    .min(1),
});

interface DayRow {
  date: string;
  question: string;
  category: string;
  difficulty: Difficulty;
  source: 'opentdb' | 'bundled';
  choices: string;
  correct: string;
}
interface Fresh {
  question: string;
  category: string;
  difficulty: Difficulty;
  source: 'opentdb' | 'bundled';
  choices: string[];
  correct: string;
}
interface AnswerRow {
  date: string;
  user_id: string;
  choice: number;
  correct: number;
}

const HISTORY_DAYS = 7;
const STREAK_LOOKBACK = 400;

export function bundledFor(date: string, rand: Rand = secureRand): Fresh {
  const b = BUNDLED[dayNumber(date) % BUNDLED.length] as (typeof BUNDLED)[number];
  return {
    question: b.question,
    category: b.category,
    difficulty: b.difficulty,
    source: 'bundled',
    choices: shuffleWith([b.correct, ...b.wrong], rand),
    correct: b.correct,
  };
}

/** Validates an Open Trivia DB response into plain text; undefined when it is unusable. */
export function parseOpenTdb(raw: unknown, rand: Rand = secureRand): Fresh | undefined {
  const parsed = Api.safeParse(raw);
  if (!parsed.success) return undefined;
  const r = parsed.data.results[0];
  if (!r) return undefined;
  const question = plain(r.question, 300);
  const correct = plain(r.correct_answer, 100);
  const all = [correct, ...r.incorrect_answers.map((a) => plain(a, 100))];
  if (!question || all.some((a) => a === '')) return undefined;
  if (new Set(all.map((a) => a.toLowerCase())).size !== all.length) return undefined;
  return {
    question,
    category: plain(r.category, 60) || 'General',
    difficulty: r.difficulty,
    source: 'opentdb',
    choices: shuffleWith(all, rand),
    correct,
  };
}

export function createServer(rand: Rand = secureRand) {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  const configOf = async (host: HostServices): Promise<Config> => manifest.config.parse((await host.config()) ?? {});
  /** Household zone: config `timeZone`, else the first admin's zone, else UTC (invalid zones fall through). */
  const zoneOf = async (host: HostServices): Promise<string> => {
    const valid = (tz: string): boolean => {
      if (!tz) return false;
      try {
        new Intl.DateTimeFormat('en-CA', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    };
    const cfg = (await configOf(host)).timeZone;
    if (valid(cfg)) return cfg;
    const admin = (await host.users()).find((u) => u.role === 'admin');
    return admin && valid(admin.timeZone) ? admin.timeZone : 'UTC';
  };
  const todayOf = async (host: HostServices): Promise<string> => localDay(host.now(), await zoneOf(host));
  const rowOf = (host: HostServices, date: string): DayRow | undefined =>
    host.store.db.get<DayRow>('SELECT * FROM m_trivia_days WHERE date = ?', [date]);

  async function fetchFresh(host: HostServices, signal: AbortSignal): Promise<Fresh | undefined> {
    const cfg = await configOf(host);
    const qs = new URLSearchParams({ amount: '1', type: 'multiple' });
    if (cfg.category > 0) qs.set('category', String(cfg.category));
    if (cfg.difficulty !== 'any') qs.set('difficulty', cfg.difficulty);
    try {
      const res = await abortable(signal, host.http.fetch<unknown>(`https://opentdb.com/api.php?${qs.toString()}`, { timeoutMs: 10_000 }));
      return parseOpenTdb(res.data, rand);
    } catch (err) {
      if (signal.aborted) throw err;
      host.log.warn('opentdb fetch failed', { error: err instanceof Error ? err.message : String(err) });
      return undefined;
    }
  }

  /** Makes sure today's question exists (remote, else bundled). A bundled one is upgraded while nobody has answered. */
  async function ensureToday(host: HostServices, signal: AbortSignal): Promise<void> {
    const date = await todayOf(host);
    const existing = rowOf(host, date);
    if (existing && existing.source === 'opentdb') return;
    const answered = host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_trivia_answers WHERE date = ?', [date])?.n ?? 0;
    if (existing && answered > 0) return;
    // A failed fetch is remembered (persisted): upgrading a bundled day is retried at most once an hour.
    const failedAt = await host.store.get<string>('failedAt');
    if (existing && failedAt && host.now().getTime() - Date.parse(failedAt) < RETRY_MS) return;
    const fresh = await fetchFresh(host, signal);
    if (fresh) await host.store.delete('failedAt');
    else await host.store.set('failedAt', host.now().toISOString());
    const q = fresh ?? (existing ? undefined : bundledFor(date, rand));
    if (!q) return;
    const args = [date, q.question, q.category, q.difficulty, q.source, JSON.stringify(q.choices), q.correct, host.now().toISOString()];
    if (!existing) {
      host.store.db.run(
        'INSERT OR IGNORE INTO m_trivia_days (date, question, category, difficulty, source, choices, correct, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        args,
      );
    } else {
      host.store.db.run(
        `UPDATE m_trivia_days SET question = ?, category = ?, difficulty = ?, source = ?, choices = ?, correct = ?
         WHERE date = ? AND NOT EXISTS (SELECT 1 FROM m_trivia_answers WHERE date = ?)`,
        [q.question, q.category, q.difficulty, q.source, JSON.stringify(q.choices), q.correct, date, date],
      );
    }
  }

  function correctDaysOf(host: HostServices, userId: string, today: string): Set<string> {
    return new Set(
      host.store.db
        .all<{ date: string }>('SELECT date FROM m_trivia_answers WHERE user_id = ? AND correct = 1 AND date >= ?', [userId, addDays(today, -STREAK_LOOKBACK)])
        .map((r) => r.date),
    );
  }

  async function snapshot(host: HostServices): Promise<Snapshot | undefined> {
    const today = await todayOf(host);
    const row = rowOf(host, today);
    if (!row) return undefined;
    const names = new Map((await host.users()).map((u) => [u.id, u.name]));
    const since = addDays(today, -STREAK_LOOKBACK);
    const answers = host.store.db.all<AnswerRow>('SELECT date, user_id, choice, correct FROM m_trivia_answers WHERE date >= ?', [since]);
    const from30 = addDays(today, -29);
    const perUser = new Map<string, { days: Set<string>; correct30: number }>();
    for (const a of answers) {
      if (!names.has(a.user_id)) continue;
      const u = perUser.get(a.user_id) ?? { days: new Set<string>(), correct30: 0 };
      if (a.correct === 1) {
        u.days.add(a.date);
        if (a.date >= from30) u.correct30 += 1;
      }
      perUser.set(a.user_id, u);
    }
    const scoreboard: ScoreRow[] = [...perUser.entries()]
      .map(([id, u]) => ({ name: names.get(id) ?? '', correct30: u.correct30, streak: streak(u.days, today) }))
      .filter((s) => s.correct30 > 0 || s.streak > 0)
      .sort((a, b) => b.correct30 - a.correct30 || b.streak - a.streak || a.name.localeCompare(b.name));
    const answeredToday = answers
      .filter((a) => a.date === today && names.has(a.user_id))
      .map((a) => names.get(a.user_id) ?? '')
      .sort((a, b) => a.localeCompare(b));
    return {
      date: today,
      qid: qidOf(row),
      question: row.question,
      category: row.category,
      difficulty: row.difficulty,
      source: row.source,
      choices: JSON.parse(row.choices) as string[], // NOTE: the correct answer is deliberately not part of the shared snapshot
      answeredToday,
      scoreboard,
    };
  }

  async function mine(host: HostServices, userId: string): Promise<Mine> {
    const date = await todayOf(host);
    const row = rowOf(host, date);
    const a = host.store.db.get<AnswerRow>('SELECT date, user_id, choice, correct FROM m_trivia_answers WHERE date = ? AND user_id = ?', [date, userId]);
    return {
      date,
      qid: row ? qidOf(row) : '',
      answered: a !== undefined,
      choice: a?.choice ?? null,
      correct: a ? a.correct === 1 : null,
      correctAnswer: a && row ? row.correct : null,
      streak: streak(correctDaysOf(host, userId, date), date),
    };
  }

  const push = async (host: HostServices): Promise<void> => {
    const snap = await snapshot(host);
    if (snap) pusherOf().push(null, snap);
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_trivia_days (
        date TEXT PRIMARY KEY,
        question TEXT NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        source TEXT NOT NULL,
        choices TEXT NOT NULL,
        correct TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE m_trivia_answers (
        date TEXT NOT NULL,
        user_id TEXT NOT NULL,
        choice INTEGER NOT NULL,
        correct INTEGER NOT NULL,
        answered_at TEXT NOT NULL,
        PRIMARY KEY (date, user_id)
      );
      CREATE INDEX m_trivia_answers_user ON m_trivia_answers (user_id, date);`,
      },
    ],
    jobs: {
      daily: async ({ host, signal }) => {
        await ensureToday(host, signal);
        await push(host);
      },
    },
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    routes(r, host) {
      // Caller's own state; the correct answer is revealed only once the caller has answered.
      r.get('/mine', { level: 'view' }, (req) => mine(host, req.user.id));

      // `view` level on purpose: answering changes only the caller's own row (one per day, never edited), and viewers are household members.
      r.post('/answer', { level: 'view', body: Answer }, async (req) => {
        const date = await todayOf(host);
        const row = rowOf(host, date);
        if (!row) throw new DashError('not_found', 'No question yet');
        if (req.body.qid !== qidOf(row)) throw new DashError('conflict', 'The question changed');
        const choices = JSON.parse(row.choices) as string[];
        const picked = choices[req.body.choice];
        if (picked === undefined) throw new DashError('invalid', 'No such answer');
        const done = host.store.db.transaction(() => {
          if (host.store.db.get('SELECT 1 FROM m_trivia_answers WHERE date = ? AND user_id = ?', [date, req.user.id])) return false;
          host.store.db.run('INSERT INTO m_trivia_answers (date, user_id, choice, correct, answered_at) VALUES (?, ?, ?, ?, ?)', [
            date,
            req.user.id,
            req.body.choice,
            picked === row.correct ? 1 : 0,
            host.now().toISOString(),
          ]);
          return true;
        });
        if (!done) throw new DashError('conflict', 'Already answered today');
        await push(host);
        return mine(host, req.user.id);
      });

      // Past days only: today's correct answer never appears here.
      r.get('/history', { level: 'view' }, async (req) => {
        const today = await todayOf(host);
        const rows = host.store.db.all<DayRow>('SELECT * FROM m_trivia_days WHERE date < ? ORDER BY date DESC LIMIT ?', [today, HISTORY_DAYS]);
        return rows.map((d): HistoryItem => {
          const a = host.store.db.get<AnswerRow>('SELECT date, user_id, choice, correct FROM m_trivia_answers WHERE date = ? AND user_id = ?', [d.date, req.user.id]);
          return {
            date: d.date,
            question: d.question,
            category: d.category,
            difficulty: d.difficulty,
            source: d.source,
            choices: JSON.parse(d.choices) as string[],
            correctAnswer: d.correct,
            myChoice: a?.choice ?? null,
          };
        });
      });
    },
  });
}

export default createServer();
