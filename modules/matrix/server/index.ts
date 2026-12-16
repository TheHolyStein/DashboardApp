import { z } from 'zod';
import { DashError, type HostServices, type ModuleInstance } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { QUADRANTS, type ItemList, type Settings } from '../manifest.js';
import { boardIdFor, canUseBoard, snapshotOf, wireOf, type ItemRow } from './board.js';

const Title = z.string().trim().min(1).max(120);
const Note = z.string().trim().max(1000);
const Quadrant = z.enum(QUADRANTS);
const NewBody = z.object({ title: Title, note: Note.optional(), quadrant: Quadrant });
const PatchBody = z.object({
  title: Title.optional(),
  note: Note.optional(),
  quadrant: Quadrant.optional(),
  done: z.boolean().optional(),
});
const TodoBody = z.object({ list: z.enum(['day', 'week', 'month', 'deadline', 'chores']).default('day') });

/** Validates inside the handler, after the instance check, so an outsider gets 404 rather than 422. */
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value ?? {});
  if (!parsed.success) throw new DashError('invalid', 'invalid request', parsed.error.issues);
  return parsed.data;
}

const settingsOf = (raw: unknown): Settings => {
  const parsed = manifest.settings.safeParse(raw);
  return parsed.success ? parsed.data : manifest.settings.parse({});
};

export const MAX_OPEN = 200;
export const KEEP_DONE = 50;

const COLUMNS = 'id, board_id, quadrant, title, note, done, done_at, created_at';

// Per-host state (pusher, epoch, revision) lives in this closure, created in `setup`.
function createServer() {
  let pusher: SnapshotPusher | undefined;
  let epoch = '';
  let rev = 0;
  const need = (): SnapshotPusher => {
    if (!pusher) throw new Error('matrix: setup has not run');
    return pusher;
  };

  const pushAll = async (host: HostServices): Promise<void> => {
    const p = need();
    const stamp = { epoch, rev };
    const instances = await host.instances<unknown>();
    for (const inst of instances) {
      const cfg = settingsOf(inst.settings);
      const board = boardIdFor(cfg.visibility, inst.ownerId);
      const rows = host.store.db.all<ItemRow>(`SELECT ${COLUMNS} FROM m_matrix_items WHERE board_id = ? AND done = 0 ORDER BY created_at, id`, [board]);
      p.push(inst.id, snapshotOf(stamp, cfg.visibility, rows));
    }
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_matrix_items (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL,
        quadrant TEXT NOT NULL,
        title TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        done INTEGER NOT NULL DEFAULT 0,
        done_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX m_matrix_items_board ON m_matrix_items (board_id, done, created_at);`,
      },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
      epoch = newId(host.now());
      rev = 0;
    },

    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') need().forget(instance.id);
      else await pushAll(host);
    },

    routes(r, host) {
      const db = host.store.db;

      const boardFor = (req: { user: { id: string }; instance: ModuleInstance<unknown> | null }) => {
        if (!req.instance) throw new DashError('not_found', 'Not found');
        const cfg = settingsOf(req.instance.settings);
        const boardId = boardIdFor(cfg.visibility, req.instance.ownerId);
        if (!canUseBoard(boardId, req.user.id)) throw new DashError('not_found', 'Not found');
        return { boardId, visibility: cfg.visibility };
      };

      const listOf = (boardId: string, visibility: 'shared' | 'private'): ItemList => ({
        epoch,
        rev,
        visibility,
        items: db
          .all<ItemRow>(`SELECT ${COLUMNS} FROM m_matrix_items WHERE board_id = ? ORDER BY created_at, id`, [boardId])
          .map(wireOf),
      });

      const find = (id: string | undefined, boardId: string): ItemRow => {
        const row = db.get<ItemRow>(`SELECT ${COLUMNS} FROM m_matrix_items WHERE id = ? AND board_id = ?`, [id ?? '', boardId]);
        if (!row) throw new DashError('not_found', 'item not found');
        return row;
      };

      /** After a write: raise the revision, answer with the board, push the snapshots (failures are logged). */
      const commit = async (board: { boardId: string; visibility: 'shared' | 'private' }): Promise<ItemList> => {
        // Keep only the newest KEEP_DONE done items per board.
        db.run(
          `DELETE FROM m_matrix_items WHERE board_id = ? AND done = 1 AND id NOT IN (
             SELECT id FROM m_matrix_items WHERE board_id = ? AND done = 1 ORDER BY done_at DESC, id DESC LIMIT ?)`,
          [board.boardId, board.boardId, KEEP_DONE],
        );
        rev += 1;
        const out = listOf(board.boardId, board.visibility);
        try {
          await pushAll(host);
        } catch (err) {
          host.log.error('matrix: refreshing snapshots failed', { err: String(err) });
        }
        return out;
      };

      const assertRoom = (boardId: string): void => {
        const open = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_matrix_items WHERE board_id = ? AND done = 0', [boardId])?.n ?? 0;
        if (open >= MAX_OPEN) throw new DashError('invalid', `at most ${MAX_OPEN} open items`, { reason: 'full' });
      };

      r.get('/items', { level: 'view', instance: 'required' }, (req) => {
        const board = boardFor(req);
        return listOf(board.boardId, board.visibility);
      });

      r.post('/items', { level: 'edit', instance: 'required' }, async (req) => {
        const board = boardFor(req);
        const body = parse(NewBody, req.body);
        assertRoom(board.boardId);
        db.run(
          'INSERT INTO m_matrix_items (id, board_id, quadrant, title, note, done, done_at, created_at) VALUES (?, ?, ?, ?, ?, 0, NULL, ?)',
          [newId(host.now()), board.boardId, body.quadrant, body.title, body.note ?? '', host.now().toISOString()],
        );
        return commit(board);
      });

      r.patch('/items/:id', { level: 'edit', instance: 'required' }, async (req) => {
        const board = boardFor(req);
        const body = parse(PatchBody, req.body);
        const row = find(req.params['id'], board.boardId);
        const done = body.done === undefined ? row.done === 1 : body.done;
        if (!done && row.done === 1) assertRoom(board.boardId);
        const doneAt = done ? (row.done === 1 ? row.done_at : host.now().toISOString()) : null;
        db.run('UPDATE m_matrix_items SET quadrant = ?, title = ?, note = ?, done = ?, done_at = ? WHERE id = ?', [
          body.quadrant ?? row.quadrant,
          body.title ?? row.title,
          body.note ?? row.note,
          done ? 1 : 0,
          doneAt,
          row.id,
        ]);
        return commit(board);
      });

      r.delete('/items/:id', { level: 'edit', instance: 'required' }, async (req) => {
        const board = boardFor(req);
        const row = find(req.params['id'], board.boardId);
        db.run('DELETE FROM m_matrix_items WHERE id = ?', [row.id]);
        return commit(board);
      });

      // Hands the item to the todo list and marks it done here. A private matrix creates a private todo for the caller.
      r.post('/items/:id/todo', { level: 'edit', instance: 'required' }, async (req) => {
        const board = boardFor(req);
        const body = parse(TodoBody, req.body);
        const row = find(req.params['id'], board.boardId);
        if (row.done === 1) throw new DashError('conflict', 'item is already done');
        const priv = board.visibility === 'private';
        host.bus.publish('todo.create.request', {
          sourceKey: `matrix:${row.id}`,
          list: body.list,
          title: row.title,
          due: null,
          assigneeId: null,
          icon: null,
          url: null,
          ownerId: priv ? req.user.id : null,
          visibility: priv ? 'private' : 'shared',
        });
        db.run('UPDATE m_matrix_items SET done = 1, done_at = ? WHERE id = ?', [host.now().toISOString(), row.id]);
        return commit(board);
      });
    },
  });
}

export default createServer();
