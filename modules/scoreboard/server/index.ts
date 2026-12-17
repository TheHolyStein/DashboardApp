import { z } from 'zod';
import { DashError, type ModuleDb } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, {
  MAX_PLAYERS,
  MAX_SCORE,
  MIN_PLAYERS,
  type GameStatus,
  type Rule,
  type Snapshot,
  type State,
  type WireGame,
  type WirePlayer,
  type WireRound,
  type WireTally,
} from '../manifest.js';
import { leadersOf, playerKey, ranked, statsOf, totalsOf } from './logic.js';

const HISTORY_LIMIT = 30;
const NAME_HINTS = 10;
const MAX_TALLIES = 24;

const GameName = z.string().trim().min(1).max(60);
const GuestName = z.string().trim().min(1).max(24);
const Score = z.number().int().min(-MAX_SCORE).max(MAX_SCORE);

const NewGame = z.object({
  name: GameName,
  rule: z.enum(['high', 'low']),
  players: z
    .array(
      z.object({ userId: z.string().min(1).max(64).optional(), name: GuestName.optional() }).refine((p) => (p.userId === undefined) !== (p.name === undefined), {
        message: 'a player is either a household user or a guest name',
      }),
    )
    .min(MIN_PLAYERS)
    .max(MAX_PLAYERS),
});
const Scores = z.object({ scores: z.record(z.string(), Score) });
const NewTally = z.object({ name: z.string().trim().min(1).max(40) });
const Adjust = z.object({ delta: z.union([z.literal(1), z.literal(-1)]) });

interface GameRow {
  id: string;
  name: string;
  rule: Rule;
  status: GameStatus;
  players: string;
  winners: string;
  created_at: string;
  finished_at: string | null;
}
interface RoundRow {
  id: string;
  game_id: string;
  seq: number;
  scores: string;
}
interface TallyRow {
  id: string;
  name: string;
  count: number;
}

const parseJson = <T>(text: string, fallback: T): T => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

function gameOf(row: GameRow, roundRows: RoundRow[]): WireGame {
  const players = parseJson<WirePlayer[]>(row.players, []);
  const rounds: WireRound[] = roundRows.map((r, i) => ({ id: r.id, n: i + 1, scores: parseJson<Record<string, number>>(r.scores, {}) }));
  const totals = totalsOf(players, rounds);
  return {
    id: row.id,
    name: row.name,
    rule: row.rule,
    status: row.status,
    players,
    rounds,
    totals,
    leaders: leadersOf(totals, row.rule, rounds.length),
    winners: parseJson<string[]>(row.winners, []),
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

function loadGames(db: ModuleDb, where: string, params: unknown[], limit?: number): WireGame[] {
  const rows = db.all<GameRow>(
    `SELECT * FROM m_scoreboard_games ${where} ORDER BY created_at DESC, id DESC${limit ? ` LIMIT ${limit}` : ''}`,
    params,
  );
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const rounds = db.all<RoundRow>(
    `SELECT * FROM m_scoreboard_rounds WHERE game_id IN (${ids.map(() => '?').join(',')}) ORDER BY seq ASC`,
    ids,
  );
  return rows.map((row) =>
    gameOf(
      row,
      rounds.filter((r) => r.game_id === row.id),
    ),
  );
}

const findGame = (db: ModuleDb, id: string): WireGame | undefined => loadGames(db, 'WHERE id = ?', [id])[0];

function activeGameOf(db: ModuleDb, id: string): WireGame {
  const game = findGame(db, id);
  if (!game) throw new DashError('not_found', 'game not found');
  if (game.status !== 'active') throw new DashError('conflict', 'the game is over');
  return game;
}

/** Scores must name exactly the game's players. */
function checkScores(game: WireGame, scores: Record<string, number>): void {
  const keys = game.players.map((p) => p.key);
  const given = Object.keys(scores);
  if (given.length !== keys.length || !keys.every((k) => given.includes(k))) {
    throw new DashError('invalid', 'a score is needed for every player');
  }
}

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('scoreboard: setup has not run');
    return pusher;
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_scoreboard_games (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        rule TEXT NOT NULL,
        status TEXT NOT NULL,
        players TEXT NOT NULL,
        winners TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        finished_at TEXT
      );
      CREATE INDEX m_scoreboard_games_status ON m_scoreboard_games (status, created_at);
      CREATE TABLE m_scoreboard_rounds (
        id TEXT PRIMARY KEY,
        game_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        scores TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX m_scoreboard_rounds_game ON m_scoreboard_rounds (game_id, seq);
      CREATE TABLE m_scoreboard_tallies (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );`,
      },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
    },

    routes(r, host) {
      const db = host.store.db;

      const talliesOf = (): WireTally[] =>
        db.all<TallyRow>('SELECT id, name, count FROM m_scoreboard_tallies ORDER BY created_at ASC, id ASC').map((t) => ({ id: t.id, name: t.name, count: t.count }));

      const snapshotOf = (): Snapshot => {
        const active = loadGames(db, "WHERE status = 'active'", [], 1)[0];
        const last = loadGames(db, "WHERE status = 'finished'", [], 1)[0];
        return {
          active: active
            ? {
                id: active.id,
                name: active.name,
                rule: active.rule,
                rounds: active.rounds.length,
                players: ranked(
                  active.players.map((p) => ({ key: p.key, name: p.name, userId: p.userId, total: active.totals[p.key] ?? 0, leader: active.leaders.includes(p.key) })),
                  active.rule,
                ),
              }
            : null,
          last: last
            ? {
                name: last.name,
                winners: last.players.filter((p) => last.winners.includes(p.key)).map((p) => p.name),
                finishedAt: last.finishedAt ?? last.createdAt,
              }
            : null,
          tallies: talliesOf().slice(0, 4),
        };
      };

      const stateOf = async (): Promise<State> => {
        const finished = loadGames(db, "WHERE status = 'finished'", []);
        const recent = db.all<{ name: string }>('SELECT name FROM m_scoreboard_games ORDER BY created_at DESC, id DESC LIMIT 60');
        const seen = new Set<string>();
        const recentNames: string[] = [];
        for (const { name } of recent) {
          const k = name.toLowerCase();
          if (!seen.has(k)) {
            seen.add(k);
            recentNames.push(name);
          }
          if (recentNames.length >= NAME_HINTS) break;
        }
        const users = (await host.users()).map((u) => ({ id: u.id, name: u.name }));
        return {
          active: loadGames(db, "WHERE status = 'active'", [], 1)[0] ?? null,
          history: loadGames(db, "WHERE status != 'active'", [], HISTORY_LIMIT),
          stats: statsOf([...finished].reverse().map((g) => ({ name: g.name, players: g.players, winners: g.winners }))),
          tallies: talliesOf(),
          recentNames,
          users,
        };
      };

      /** After every write: push the snapshot (deduped), answer with the whole state. */
      const commit = async (): Promise<State> => {
        pusherOf().push(null, snapshotOf());
        return stateOf();
      };

      r.get('/state', { level: 'view' }, () => stateOf());

      r.post('/games', { level: 'edit', body: NewGame }, async (req) => {
        const users = new Map((await host.users()).map((u) => [u.id, u.name]));
        // every await is done: check and insert in one synchronous step
        if (loadGames(db, "WHERE status = 'active'", [], 1).length > 0) throw new DashError('conflict', 'a game is already running');
        const players: WirePlayer[] = [];
        for (const p of req.body.players) {
          if (p.userId !== undefined) {
            const name = users.get(p.userId);
            if (name === undefined) throw new DashError('invalid', 'unknown household member');
            players.push({ key: playerKey(p.userId, name), name, userId: p.userId });
          } else if (p.name !== undefined) {
            players.push({ key: playerKey(null, p.name), name: p.name, userId: null });
          }
        }
        if (new Set(players.map((p) => p.key)).size !== players.length) throw new DashError('invalid', 'a player appears twice');
        db.run(
          "INSERT INTO m_scoreboard_games (id, name, rule, status, players, created_at) VALUES (?, ?, ?, 'active', ?, ?)",
          [newId(host.now()), req.body.name, req.body.rule, JSON.stringify(players), host.now().toISOString()],
        );
        return commit();
      });

      r.post('/games/:id/rounds', { level: 'edit', body: Scores }, async (req) => {
        const game = activeGameOf(db, req.params['id'] ?? '');
        checkScores(game, req.body.scores);
        const seq = (db.get<{ m: number | null }>('SELECT MAX(seq) AS m FROM m_scoreboard_rounds WHERE game_id = ?', [game.id])?.m ?? 0) + 1;
        db.run('INSERT INTO m_scoreboard_rounds (id, game_id, seq, scores, created_at) VALUES (?, ?, ?, ?, ?)', [
          newId(host.now()),
          game.id,
          seq,
          JSON.stringify(req.body.scores),
          host.now().toISOString(),
        ]);
        return commit();
      });

      r.put('/games/:id/rounds/:roundId', { level: 'edit', body: Scores }, async (req) => {
        const game = activeGameOf(db, req.params['id'] ?? '');
        if (!game.rounds.some((x) => x.id === req.params['roundId'])) throw new DashError('not_found', 'round not found');
        checkScores(game, req.body.scores);
        db.run('UPDATE m_scoreboard_rounds SET scores = ? WHERE id = ? AND game_id = ?', [JSON.stringify(req.body.scores), req.params['roundId'], game.id]);
        return commit();
      });

      r.delete('/games/:id/rounds/:roundId', { level: 'edit' }, async (req) => {
        const game = activeGameOf(db, req.params['id'] ?? '');
        db.run('DELETE FROM m_scoreboard_rounds WHERE id = ? AND game_id = ?', [req.params['roundId'], game.id]);
        return commit();
      });

      r.post('/games/:id/finish', { level: 'edit' }, async (req) => {
        const game = activeGameOf(db, req.params['id'] ?? '');
        if (game.rounds.length === 0) throw new DashError('invalid', 'play at least one round first');
        db.run("UPDATE m_scoreboard_games SET status = 'finished', winners = ?, finished_at = ? WHERE id = ?", [
          JSON.stringify(game.leaders),
          host.now().toISOString(),
          game.id,
        ]);
        return commit();
      });

      r.post('/games/:id/abandon', { level: 'edit' }, async (req) => {
        const game = activeGameOf(db, req.params['id'] ?? '');
        db.run("UPDATE m_scoreboard_games SET status = 'abandoned', finished_at = ? WHERE id = ?", [host.now().toISOString(), game.id]);
        return commit();
      });

      r.post('/tallies', { level: 'edit', body: NewTally }, async (req) => {
        const total = db.get<{ c: number }>('SELECT COUNT(*) AS c FROM m_scoreboard_tallies')?.c ?? 0;
        if (total >= MAX_TALLIES) throw new DashError('conflict', 'too many counters');
        db.run('INSERT INTO m_scoreboard_tallies (id, name, count, created_at) VALUES (?, ?, 0, ?)', [newId(host.now()), req.body.name, host.now().toISOString()]);
        return commit();
      });

      const tallyExists = (id: string): void => {
        if (!db.get('SELECT id FROM m_scoreboard_tallies WHERE id = ?', [id])) throw new DashError('not_found', 'counter not found');
      };

      r.post('/tallies/:id/adjust', { level: 'edit', body: Adjust }, async (req) => {
        const id = req.params['id'] ?? '';
        tallyExists(id);
        db.run('UPDATE m_scoreboard_tallies SET count = count + ? WHERE id = ?', [req.body.delta, id]);
        return commit();
      });

      r.post('/tallies/:id/reset', { level: 'edit' }, async (req) => {
        const id = req.params['id'] ?? '';
        tallyExists(id);
        db.run('UPDATE m_scoreboard_tallies SET count = 0 WHERE id = ?', [id]);
        return commit();
      });

      r.delete('/tallies/:id', { level: 'edit' }, (req) => {
        db.run('DELETE FROM m_scoreboard_tallies WHERE id = ?', [req.params['id']]);
        pusherOf().push(null, snapshotOf());
        return undefined;
      });
    },
  });
}

export default createServer();
