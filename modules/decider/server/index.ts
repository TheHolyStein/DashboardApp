import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { DashError } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { HISTORY, type DecisionResult, type ListFull, type ResultKind, type Snapshot } from '../manifest.js';
import { carryUsed, nextTurn, notationOf, parseDice, rollDice, type Rng } from './dice.js';

export const cryptoRng: Rng = { int: (min, maxExclusive) => randomInt(min, maxExclusive) };

const KEEP = 50;

const Roll = z.object({
  notation: z
    .string()
    .trim()
    .max(20)
    .refine((v) => parseDice(v) !== null, 'Use NdM, NdM+K, NdM-K or dM (N 1-20, M 2-1000)'),
});

const ListBody = z
  .object({
    kind: z.enum(['pick', 'rotation']),
    name: z.string().trim().min(1).max(60),
    items: z.array(z.string().trim().min(1).max(80)).min(1).max(50),
  })
  .refine((b) => b.kind === 'pick' || b.items.length >= 2, { message: 'A rotation needs at least 2 members', path: ['items'] })
  .refine((b) => b.kind === 'pick' || new Set(b.items.map((i) => i.toLowerCase())).size === b.items.length, {
    message: 'Members must be unique',
    path: ['items'],
  });

interface ResultRow {
  id: string;
  kind: ResultKind;
  label: string;
  total: number | null;
  rolls: string | null;
  modifier: number | null;
  coin: 'heads' | 'tails' | null;
  text: string | null;
  remaining: number | null;
  size: number | null;
  by: string;
  at: string;
}
interface ListRow {
  id: string;
  kind: 'pick' | 'rotation';
  name: string;
  items: string;
  used: string;
}

const strings = (json: string): string[] => {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
const numbers = (json: string | null): number[] | null => {
  if (json === null) return null;
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : null;
  } catch {
    return null;
  }
};

export function createServer(rng: Rng = cryptoRng) {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_decider_lists (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        items TEXT NOT NULL,
        used TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
      CREATE INDEX m_decider_lists_created ON m_decider_lists (created_at);
      CREATE TABLE m_decider_results (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        total INTEGER,
        rolls TEXT,
        modifier INTEGER,
        coin TEXT,
        text TEXT,
        remaining INTEGER,
        size INTEGER,
        by_name TEXT NOT NULL,
        at TEXT NOT NULL
      );`,
      },
    ],
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    routes(r, host) {
      const listRows = (): ListRow[] =>
        host.store.db.all<ListRow>('SELECT id, kind, name, items, used FROM m_decider_lists ORDER BY created_at, id');

      const full = (row: ListRow): ListFull => {
        const items = strings(row.items);
        return { id: row.id, kind: row.kind, name: row.name, items, used: strings(row.used).filter((u) => items.includes(u)) };
      };

      const snapshot = (): Snapshot => {
        const rows = host.store.db.all<ResultRow>(
          `SELECT id, kind, label, total, rolls, modifier, coin, text, remaining, size, by_name AS by, at
           FROM m_decider_results ORDER BY seq DESC LIMIT ${HISTORY}`,
        );
        return {
          results: rows.map((x) => ({ ...x, rolls: numbers(x.rolls) })),
          lists: listRows().map((l) => ({ id: l.id, kind: l.kind, name: l.name, count: strings(l.items).length })),
        };
      };

      const record = (req: { user: { name: string } }, part: Partial<DecisionResult> & { kind: ResultKind; label: string }): DecisionResult => {
        const result: DecisionResult = {
          id: newId(host.now()),
          total: null,
          rolls: null,
          modifier: null,
          coin: null,
          text: null,
          remaining: null,
          size: null,
          by: req.user.name,
          at: host.now().toISOString(),
          ...part,
        };
        host.store.db.run(
          `INSERT INTO m_decider_results (id, kind, label, total, rolls, modifier, coin, text, remaining, size, by_name, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            result.id, result.kind, result.label, result.total, result.rolls === null ? null : JSON.stringify(result.rolls),
            result.modifier, result.coin, result.text, result.remaining, result.size, result.by, result.at,
          ],
        );
        host.store.db.run(
          'DELETE FROM m_decider_results WHERE seq <= (SELECT COALESCE(MAX(seq), 0) FROM m_decider_results) - ?',
          [KEEP],
        );
        pusherOf().push(null, snapshot());
        return result;
      };

      const listOf = (id: string | undefined): ListRow => {
        const row = listRows().find((l) => l.id === id);
        if (!row) throw new DashError('not_found', 'Not found');
        return row;
      };

      r.get('/snapshot', { level: 'view' }, () => snapshot());
      r.get('/lists', { level: 'view' }, () => listRows().map(full));

      r.post('/roll', { level: 'edit', body: Roll }, (req) => {
        const dice = parseDice(req.body.notation);
        if (!dice) throw new DashError('invalid', 'Invalid dice notation');
        const { rolls, total } = rollDice(dice, rng);
        return record(req, { kind: 'dice', label: notationOf(dice), rolls, total, modifier: dice.modifier });
      });

      r.post('/coin', { level: 'edit' }, (req) => record(req, { kind: 'coin', label: '', coin: rng.int(0, 2) === 0 ? 'heads' : 'tails' }));

      r.post('/lists', { level: 'edit', body: ListBody }, (req) => {
        const id = newId(host.now());
        host.store.db.run('INSERT INTO m_decider_lists (id, kind, name, items, used, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
          id, req.body.kind, req.body.name, JSON.stringify(req.body.items), '[]', host.now().toISOString(),
        ]);
        pusherOf().push(null, snapshot());
        return full(listOf(id));
      });

      r.put('/lists/:id', { level: 'edit', body: ListBody }, (req) => {
        const row = listOf(req.params['id']);
        // The kind is fixed once created; a rotation keeps the turns of members that stay.
        if (req.body.kind !== row.kind) throw new DashError('invalid', 'The kind of a list cannot change');
        const used = carryUsed(strings(row.items), req.body.items, strings(row.used));
        host.store.db.run('UPDATE m_decider_lists SET name = ?, items = ?, used = ? WHERE id = ?', [
          req.body.name, JSON.stringify(req.body.items), JSON.stringify(used), row.id,
        ]);
        pusherOf().push(null, snapshot());
        return full(listOf(row.id));
      });

      r.delete('/lists/:id', { level: 'edit' }, (req) => {
        host.store.db.run('DELETE FROM m_decider_lists WHERE id = ?', [req.params['id']]);
        pusherOf().push(null, snapshot());
        return undefined;
      });

      // Pick one at random (pick lists) or take the next fair turn (rotations). Changes shared state, so `edit`.
      r.post('/lists/:id/pick', { level: 'edit' }, (req) => {
        const row = listOf(req.params['id']);
        const items = strings(row.items);
        if (items.length === 0) throw new DashError('invalid', 'The list is empty');
        if (row.kind === 'pick') {
          return record(req, { kind: 'pick', label: row.name, text: items[rng.int(0, items.length)] as string, size: items.length });
        }
        const turn = nextTurn(items, strings(row.used), rng);
        host.store.db.run('UPDATE m_decider_lists SET used = ? WHERE id = ?', [JSON.stringify(turn.used), row.id]);
        return record(req, { kind: 'rotation', label: row.name, text: turn.who, remaining: turn.remaining, size: items.length });
      });
    },
  });
}

export default createServer();
