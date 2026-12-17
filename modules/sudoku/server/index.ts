import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, { DIFFICULTIES, type BoardEntry, type Difficulty, type Game, type Snapshot, type Status } from '../manifest.js';
import { dailyPuzzle, fromText, isValidSolution, toText, type Puzzle } from './generator.js';

/** Largest elapsed time a game can report: a day. */
const MAX_ELAPSED = 86_400;
/** Seconds the first save may claim (the client saves right at the first move). */
const FIRST_SAVE_SLACK = 30;
/** Slack on top of real time between two saves (clock jitter, a throttled timer). */
const SAVE_SLACK = 3;
const TOP = 5;

const Diff = z.enum(['easy', 'medium', 'hard']);
const SaveBody = z.object({
  difficulty: Diff,
  values: z.string().regex(/^[0-9]{81}$/),
  pencil: z.array(z.number().int().min(0).max(511)).length(81),
  elapsedSec: z.number().int().min(0).max(MAX_ELAPSED),
});
const CheckBody = z.object({ difficulty: Diff });
const DiffQuery = z.object({ difficulty: Diff.default('easy') });

interface Row {
  user_id: string;
  date: string;
  difficulty: string;
  vals: string;
  pencil: string;
  elapsed_sec: number;
  updated_at: string;
  solved_at: string | null;
  solved_sec: number | null;
}
type User = Awaited<ReturnType<HostServices['users']>>[number];

/** The puzzle day: the UTC date, so every household member gets the same puzzle. */
const dayOf = (now: Date): string => now.toISOString().slice(0, 10);
const EMPTY_PENCIL = JSON.stringify(new Array<number>(81).fill(0));

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('sudoku: setup has not run');
    return pusher;
  };
  /** Today's puzzles, kept in memory only (generation is deterministic, so a restart rebuilds the same ones). */
  let cache = new Map<string, Puzzle>();
  const puzzleOf = (date: string, difficulty: Difficulty): Puzzle => {
    const key = `${date}:${difficulty}`;
    let p = cache.get(key);
    if (!p) {
      if (![...cache.keys()].some((k) => k.startsWith(date))) cache = new Map(); // a new day: drop yesterday's
      p = dailyPuzzle(date, difficulty);
      cache.set(key, p);
    }
    return p;
  };

  const rowOf = (db: HostServices['store']['db'], userId: string, date: string, difficulty: Difficulty): Row | undefined =>
    db.get<Row>('SELECT * FROM m_sudoku_games WHERE user_id = ? AND date = ? AND difficulty = ?', [userId, date, difficulty]);

  const pencilOf = (row: Row | undefined): number[] => {
    try {
      const arr: unknown = JSON.parse(row?.pencil ?? EMPTY_PENCIL);
      if (Array.isArray(arr) && arr.length === 81) return arr.map((n) => (typeof n === 'number' ? n : 0));
    } catch {
      /* fall through */
    }
    return new Array<number>(81).fill(0);
  };

  const gameOf = (date: string, difficulty: Difficulty, row: Row | undefined): Game => ({
    date,
    difficulty,
    givens: toText(puzzleOf(date, difficulty).puzzle),
    values: row?.vals ?? toText(puzzleOf(date, difficulty).puzzle),
    pencil: pencilOf(row),
    elapsedSec: row?.elapsed_sec ?? 0,
    solved: row?.solved_at != null,
    solvedSec: row?.solved_sec ?? null,
  });

  const statusOf = (date: string, difficulty: Difficulty, row: Row | undefined): Status => {
    const givens = puzzleOf(date, difficulty).puzzle;
    const blanks = givens.filter((v) => v === 0).length;
    if (!row) return { state: 'new', filled: 0, blanks, elapsedSec: 0, solvedSec: null };
    const filled = fromText(row.vals).filter((v, i) => v !== 0 && givens[i] === 0).length;
    return {
      state: row.solved_at ? 'solved' : 'started',
      filled,
      blanks,
      elapsedSec: row.elapsed_sec,
      solvedSec: row.solved_sec,
    };
  };

  /** Today's household leaderboard per difficulty (names and times only), fastest first, `mine` set for `viewer`. */
  const boardOf = (db: HostServices['store']['db'], users: User[], date: string, viewer: string): Record<Difficulty, BoardEntry[]> => {
    const out: Record<Difficulty, BoardEntry[]> = { easy: [], medium: [], hard: [] };
    for (const d of DIFFICULTIES) {
      const rows = db.all<{ user_id: string; solved_sec: number }>(
        'SELECT user_id, solved_sec FROM m_sudoku_games WHERE date = ? AND difficulty = ? AND solved_at IS NOT NULL ORDER BY solved_sec ASC, solved_at ASC, user_id ASC LIMIT ?',
        [date, d, TOP],
      );
      out[d] = rows.map((r) => ({
        name: users.find((u) => u.id === r.user_id)?.name ?? '?',
        seconds: r.solved_sec,
        mine: r.user_id === viewer,
      }));
    }
    return out;
  };

  const snapshotOf = (db: HostServices['store']['db'], users: User[], now: Date, ownerId: string): Snapshot => {
    const date = dayOf(now);
    const mine = {} as Record<Difficulty, Status>;
    for (const d of DIFFICULTIES) mine[d] = statusOf(date, d, rowOf(db, ownerId, date, d));
    return { date, mine, board: boardOf(db, users, date, ownerId) };
  };

  const pushAll = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const wait = <T>(p: Promise<T>): Promise<T> => (signal ? abortable(signal, p) : p);
    const [instances, users] = await wait(Promise.all([host.instances(), host.users()]));
    const now = host.now();
    for (const inst of instances) pusherOf().push(inst.id, snapshotOf(host.store.db, users, now, inst.ownerId));
  };
  const refresh = async (host: HostServices): Promise<void> => {
    try {
      await pushAll(host);
    } catch (err) {
      host.log.error('sudoku: refreshing snapshots failed', { err: String(err) });
    }
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_sudoku_games (
        user_id TEXT NOT NULL,
        date TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        vals TEXT NOT NULL,
        pencil TEXT NOT NULL,
        started_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        elapsed_sec INTEGER NOT NULL,
        solved_at TEXT,
        solved_sec INTEGER,
        PRIMARY KEY (user_id, date, difficulty)
      );
      CREATE INDEX m_sudoku_games_board ON m_sudoku_games (date, difficulty, solved_sec);`,
      },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
    },

    jobs: {
      // The puzzle day turns over at 00:00 UTC; the pusher drops snapshots whose content did not change.
      rollover: async ({ host, signal }) => {
        await pushAll(host, signal);
      },
    },

    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') pusherOf().forget(instance.id);
      else await refresh(host);
    },

    routes(r, host) {
      const db = host.store.db;

      r.get('/game', { level: 'view', query: DiffQuery }, (req) => {
        const date = dayOf(host.now());
        const { difficulty } = req.query;
        return gameOf(date, difficulty, rowOf(db, req.user.id, date, difficulty));
      });

      // Saves the caller's grid and notes. Givens are fixed, a solved game is final, elapsed time only grows and by at
      // most the real time since the last save.
      r.put('/game', { level: 'edit', body: SaveBody }, async (req) => {
        const now = host.now();
        const date = dayOf(now);
        const { difficulty, values, pencil, elapsedSec } = req.body;
        const { puzzle, solution } = puzzleOf(date, difficulty);
        const row = rowOf(db, req.user.id, date, difficulty);
        if (row?.solved_at) throw new DashError('conflict', 'This puzzle is already solved');
        const next = fromText(values);
        if (puzzle.some((g, i) => g !== 0 && next[i] !== g)) throw new DashError('invalid', 'The given cells cannot change');
        // A cell with a digit carries no notes.
        const notes = pencil.map((m, i) => ((next[i] ?? 0) === 0 ? m : 0));
        const before = row?.elapsed_sec ?? 0;
        const sinceSec = row ? Math.max(0, Math.floor((now.getTime() - Date.parse(row.updated_at)) / 1000)) : 0;
        const allowed = before + sinceSec + (row ? SAVE_SLACK : FIRST_SAVE_SLACK);
        const elapsed = Math.min(Math.max(elapsedSec, before), allowed, MAX_ELAPSED);
        const solved = isValidSolution(next) && next.every((v, i) => v === solution[i]);
        const iso = now.toISOString();
        db.run(
          `INSERT INTO m_sudoku_games (user_id, date, difficulty, vals, pencil, started_at, updated_at, elapsed_sec, solved_at, solved_sec)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id, date, difficulty) DO UPDATE SET vals = excluded.vals, pencil = excluded.pencil,
             updated_at = excluded.updated_at, elapsed_sec = excluded.elapsed_sec, solved_at = excluded.solved_at, solved_sec = excluded.solved_sec`,
          [req.user.id, date, difficulty, toText(next), JSON.stringify(notes), iso, iso, elapsed, solved ? iso : null, solved ? elapsed : null],
        );
        await refresh(host);
        return gameOf(date, difficulty, rowOf(db, req.user.id, date, difficulty));
      });

      // Which of the caller's saved, filled cells differ from the solution. Nothing else about the solution leaves the server.
      r.post('/check', { level: 'edit', body: CheckBody }, (req) => {
        const date = dayOf(host.now());
        const { difficulty } = req.body;
        const row = rowOf(db, req.user.id, date, difficulty);
        const { puzzle, solution } = puzzleOf(date, difficulty);
        const wrong: number[] = [];
        if (row) {
          fromText(row.vals).forEach((v, i) => {
            if (v !== 0 && puzzle[i] === 0 && v !== solution[i]) wrong.push(i);
          });
        }
        return { wrong };
      });

      r.get('/board', { level: 'view' }, async (req) => ({
        date: dayOf(host.now()),
        board: boardOf(db, await host.users(), dayOf(host.now()), req.user.id),
      }));
    },
  });
}

export default createServer();
