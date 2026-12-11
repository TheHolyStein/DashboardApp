import { z } from 'zod';
import { DashError, type HostServices, type ModuleDb, type ModuleInstance } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { NOTE_COLORS, type NoteList, type Settings } from '../manifest.js';
import {
  boardIdFor,
  canUseBoard,
  deleteNote,
  findNote,
  insertNote,
  listBoard,
  snapshotOf,
  updateNote,
  wireOf,
} from './notes.js';
import { mentionedHandles, NoteText } from './text.js';

const REV_KEY = 'rev';

const ColorField = z.enum(NOTE_COLORS);
const NewBody = z.object({ text: NoteText, color: ColorField.optional() });
const PatchBody = z.object({
  version: z.number().int().min(1),
  text: NoteText.optional(),
  color: ColorField.optional(),
  pinned: z.boolean().optional(),
});
const VersionQuery = z.object({ version: z.coerce.number().int().min(1) });

/**
 * Validates a body or query inside the handler, after the instance check. The server validates `body:`/`query:` schemas
 * before it resolves the instance, so a caller who may not see the instance would get 422 instead of 404.
 */
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new DashError('invalid', 'invalid request', parsed.error.issues);
  return parsed.data;
}

type User = Awaited<ReturnType<HostServices['users']>>[number];
type Names = ReadonlyMap<string, string>;
type Stamp = { epoch: string; rev: number };

interface Board {
  boardId: string;
  kind: 'shared' | 'private';
}

interface State {
  pusher: SnapshotPusher;
  /** Names this boot: a client applies data from a new epoch even with a lower rev. */
  epoch: string;
  /**
   * One revision for all notes data (the boards are shared). Raised in the same synchronous step in which a change
   * becomes visible (right after the SQLite write), never before; snapshots read `{ epoch, rev }` before their first await.
   */
  rev: number;
}

/** Settings as stored, falling back to the defaults for a value this version does not understand. */
const settingsOf = (raw: unknown): Settings => {
  const parsed = manifest.settings.safeParse(raw);
  return parsed.success ? parsed.data : manifest.settings.parse({});
};

const namesOf = (users: User[]): Names => new Map(users.map((u) => [u.id, u.name]));

// Per-host state (the snapshot pusher, the revision) lives in this closure and is created in `setup`, never at module scope.
function createServer() {
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('notes: setup has not run');
    return state;
  };
  const stamp = (): Stamp => ({ epoch: need().epoch, rev: need().rev });
  /** Synchronous: call it right after the write it stands for. */
  const bump = (): number => ++need().rev;

  /** Best effort: the in-memory revision is already right; a failed write is logged. */
  const persistRev = async (host: HostServices, rev: number): Promise<void> => {
    try {
      await host.store.set(REV_KEY, rev);
    } catch (err) {
      host.log.error('notes: saving the revision failed', { err: String(err) });
    }
  };

  /** Rebuilds every placed instance's snapshot; the pusher drops the identical ones. */
  const pushAll = async (host: HostServices): Promise<void> => {
    const s = need();
    const st = stamp(); // before the first await
    const [instances, users] = await Promise.all([host.instances<unknown>(), host.users()]);
    const names = namesOf(users);
    for (const inst of instances) {
      const cfg = settingsOf(inst.settings);
      s.pusher.push(inst.id, snapshotOf(host.store.db, st, cfg.boardId, boardIdFor(cfg.boardId, inst.ownerId), cfg.max, names));
    }
  };

  /** The follow-up of a change whose revision the caller already raised: persist, push. Failures are logged. */
  const finish = async (host: HostServices, rev: number): Promise<void> => {
    const saved = persistRev(host, rev); // started before any await, so writes stay in bump order
    try {
      await pushAll(host);
    } catch (err) {
      host.log.error('notes: refreshing snapshots failed', { err: String(err) });
    }
    await saved;
  };

  /** One notification per new note, to every mentioned user except the author. Shared board only (see README). */
  const notifyMentions = (host: HostServices, text: string, authorId: string, users: User[]): void => {
    const byHandle = new Map(users.map((u) => [u.handle.toLowerCase(), u]));
    const targets = mentionedHandles(text)
      .map((h) => byHandle.get(h))
      .filter((u): u is User => u !== undefined && u.id !== authorId);
    if (targets.length === 0) return;
    // The title names no note text: a mention must not leak a note to someone who may not read its board.
    host.notify({
      level: 'info',
      title: 'You were mentioned in Notes',
      titleKey: 'm.notes.notify.mention',
      userIds: targets.map((u) => u.id),
    });
  };

  const listOf = (db: ModuleDb, board: Board, st: Stamp, users: User[]): NoteList => {
    const names = namesOf(users);
    return { ...st, board: board.kind, notes: listBoard(db, board.boardId).map((row) => wireOf(row, names)) };
  };

  return defineServer({
    manifest,
    // One migration holds the table and its index. Ids ascend from 1; never edit a shipped one.
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_notes_notes (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL,
        author_id TEXT NOT NULL,
        text TEXT NOT NULL,
        color TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX m_notes_notes_board ON m_notes_notes (board_id, pinned, created_at);`,
      },
    ],

    async setup(host) {
      const saved = await host.store.get<number>(REV_KEY);
      state = {
        pusher: createSnapshotPusher(host),
        epoch: newId(host.now()),
        rev: typeof saved === 'number' ? saved : 0,
      };
    },

    onInstanceChange: async (kind, instance, host) => {
      const s = need();
      if (kind === 'removed') s.pusher.forget(instance.id);
      else await pushAll(host);
    },

    routes(r, host) {
      const db = host.store.db;

      /**
       * The board the caller's instance shows. A private board is only the owner's: anybody else gets the same 404
       * as for a missing instance.
       */
      const boardFor = (req: { user: { id: string }; instance: ModuleInstance<unknown> | null }): Board => {
        if (!req.instance) throw new DashError('not_found', 'Not found');
        const cfg = settingsOf(req.instance.settings);
        const boardId = boardIdFor(cfg.boardId, req.instance.ownerId);
        if (!canUseBoard(boardId, req.user.id)) throw new DashError('not_found', 'Not found');
        return { boardId, kind: cfg.boardId };
      };

      const staleNote = (id: string, boardId: string, users: User[]): DashError => {
        const current = findNote(db, id, boardId);
        if (!current) return new DashError('not_found', 'note not found');
        return new DashError('conflict', 'the note was changed by someone else', { note: wireOf(current, namesOf(users)) });
      };

      /**
       * Call right after a successful write: raises the revision, answers with the board, then persists and pushes.
       * `beforeFinish` runs synchronously after the bump and list, before anything is awaited.
       */
      const commit = async (board: Board, users: User[], beforeFinish?: () => void): Promise<NoteList> => {
        const rev = bump();
        const out = listOf(db, board, stamp(), users);
        beforeFinish?.();
        await finish(host, rev);
        return out;
      };

      r.get('/notes', { level: 'view', instance: 'required' }, async (req) => {
        const board = boardFor(req);
        const st = stamp(); // before the first await
        return listOf(db, board, st, await host.users());
      });

      r.post('/notes', { level: 'edit', instance: 'required' }, async (req) => {
        const board = boardFor(req);
        const body = parse(NewBody, req.body);
        const users = await host.users();
        const now = host.now();
        // The write and the revision move in one synchronous step.
        insertNote(db, {
          id: newId(now),
          boardId: board.boardId,
          authorId: req.user.id,
          text: body.text,
          color: body.color ?? 'default',
          at: now.toISOString(),
        });
        return commit(board, users, () => {
          if (board.kind === 'shared') notifyMentions(host, body.text, req.user.id, users);
        });
      });

      r.patch('/notes/:id', { level: 'edit', instance: 'required' }, async (req) => {
        const board = boardFor(req);
        const { version, ...patch } = parse(PatchBody, req.body);
        const users = await host.users();
        const id = req.params['id'] ?? '';
        const row = findNote(db, id, board.boardId);
        if (!row) throw new DashError('not_found', 'note not found');
        const ok = row.version === version && updateNote(db, row, patch, version, host.now().toISOString());
        if (!ok) throw staleNote(id, board.boardId, users);
        return commit(board, users);
      });

      // Like the todo module, the version comes in the query: a DELETE carries no body.
      r.delete('/notes/:id', { level: 'edit', instance: 'required' }, async (req) => {
        const board = boardFor(req);
        const { version } = parse(VersionQuery, req.query);
        const users = await host.users();
        const id = req.params['id'] ?? '';
        const row = findNote(db, id, board.boardId);
        if (!row) throw new DashError('not_found', 'note not found');
        const ok = row.version === version && deleteNote(db, id, version);
        if (!ok) throw staleNote(id, board.boardId, users);
        return commit(board, users);
      });
    },
  });
}

export default createServer();
