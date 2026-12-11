import type { ModuleDb } from '@dash/contract';
import { NOTE_COLORS, type NoteColor, type Snapshot, type SnapshotNote, type WireNote } from '../manifest.js';
import { excerpt } from './text.js';

export interface NoteRow {
  id: string;
  board_id: string;
  author_id: string;
  text: string;
  color: string;
  pinned: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export const SHARED = 'shared';
/** The board id of an instance: `shared`, or the private board of the instance owner (`user:<id>`). */
export const boardIdFor = (kind: 'shared' | 'private', ownerId: string): string => (kind === 'shared' ? SHARED : `user:${ownerId}`);
/** Whether `userId` may read or write the board: the shared one for everybody, a private one only for its owner. */
export const canUseBoard = (boardId: string, userId: string): boolean => boardId === SHARED || boardId === `user:${userId}`;

const COLUMNS = 'id, board_id, author_id, text, color, pinned, version, created_at, updated_at';
const ORDER = 'ORDER BY pinned DESC, created_at DESC, id DESC';

const isColor = (c: string): c is NoteColor => NOTE_COLORS.some((known) => known === c);
const asColor = (c: string): NoteColor => (isColor(c) ? c : 'default');

export function wireOf(row: NoteRow, names: ReadonlyMap<string, string>): WireNote {
  return {
    id: row.id,
    text: row.text,
    color: asColor(row.color),
    pinned: row.pinned === 1,
    authorId: row.author_id,
    authorName: names.get(row.author_id) ?? '',
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listBoard(db: ModuleDb, boardId: string): NoteRow[] {
  return db.all<NoteRow>(`SELECT ${COLUMNS} FROM m_notes_notes WHERE board_id = ? ${ORDER}`, [boardId]);
}

export function findNote(db: ModuleDb, id: string, boardId: string): NoteRow | undefined {
  return db.get<NoteRow>(`SELECT ${COLUMNS} FROM m_notes_notes WHERE id = ? AND board_id = ?`, [id, boardId]);
}

export function insertNote(
  db: ModuleDb,
  row: { id: string; boardId: string; authorId: string; text: string; color: NoteColor; at: string },
): void {
  db.run(
    'INSERT INTO m_notes_notes (id, board_id, author_id, text, color, pinned, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)',
    [row.id, row.boardId, row.authorId, row.text, row.color, row.at, row.at],
  );
}

/** Changes the given fields when the version still matches; the caller has checked the note exists. */
export function updateNote(
  db: ModuleDb,
  row: NoteRow,
  patch: { text?: string | undefined; color?: NoteColor | undefined; pinned?: boolean | undefined },
  version: number,
  at: string,
): boolean {
  const res = db.run(
    'UPDATE m_notes_notes SET text = ?, color = ?, pinned = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?',
    [patch.text ?? row.text, patch.color ?? row.color, (patch.pinned ?? row.pinned === 1) ? 1 : 0, at, row.id, version],
  );
  return res.changes === 1;
}

export function deleteNote(db: ModuleDb, id: string, version: number): boolean {
  return db.run('DELETE FROM m_notes_notes WHERE id = ? AND version = ?', [id, version]).changes === 1;
}

export function snapshotOf(
  db: ModuleDb,
  stamp: { epoch: string; rev: number },
  boardKind: 'shared' | 'private',
  boardId: string,
  max: number,
  names: ReadonlyMap<string, string>,
): Snapshot {
  if (boardKind === 'private') return { ...stamp, board: 'private', hidden: true, total: 0, notes: [] };
  const rows = listBoard(db, boardId);
  const notes: SnapshotNote[] = rows.slice(0, max).map((r) => ({
    id: r.id,
    text: excerpt(r.text),
    color: asColor(r.color),
    pinned: r.pinned === 1,
    authorName: names.get(r.author_id) ?? '',
  }));
  return { ...stamp, board: 'shared', hidden: false, total: rows.length, notes };
}
