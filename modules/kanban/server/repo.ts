import { DashError, type ModuleDb } from '@dash/contract';
import { newId } from '@dash/module-kit';
import { planMove, shift } from './moves.js';
import {
  MAX_ARCHIVED_PER_BOARD, MAX_BOARDS, MAX_CARDS_PER_BOARD, MAX_COLUMNS,
  type ArchivedDto, type BoardDto, type CardColor, type CardDto, type Dir, type KanbanSnapshot, type MineDto,
} from './model.js';

interface BoardRow { id: string; name: string }
interface ColRow { id: string; board_id: string; name: string; wip: number | null }
interface CardRow {
  id: string; board_id: string; column_id: string; title: string; notes: string;
  assignee_id: string | null; due: string | null; color: string | null;
}

const notFound = (what: string): DashError => new DashError('not_found', `${what} not found`);

export function snapshotOf(db: ModuleDb): KanbanSnapshot {
  const boards = db.all<BoardRow>('SELECT id, name FROM m_kanban_boards ORDER BY pos, id');
  const cols = db.all<ColRow>('SELECT id, board_id, name, wip FROM m_kanban_columns ORDER BY pos, id');
  const cards = db.all<CardRow>(
    'SELECT id, board_id, column_id, title, notes, assignee_id, due, color FROM m_kanban_cards WHERE archived = 0 ORDER BY pos, id',
  );
  const byColumn = new Map<string, CardDto[]>();
  for (const c of cards) {
    const list = byColumn.get(c.column_id) ?? [];
    list.push({ id: c.id, title: c.title, notes: c.notes, assigneeId: c.assignee_id, due: c.due, color: c.color as CardColor | null });
    byColumn.set(c.column_id, list);
  }
  return {
    boards: boards.map(
      (b): BoardDto => ({
        id: b.id,
        name: b.name,
        columns: cols
          .filter((c) => c.board_id === b.id)
          .map((c) => ({ id: c.id, name: c.name, wip: c.wip, cards: byColumn.get(c.id) ?? [] })),
      }),
    ),
  };
}

export function mineOf(db: ModuleDb, userId: string): MineDto {
  const rows = db.all<{ id: string; title: string; board: string; col: string }>(
    `SELECT c.id AS id, c.title AS title, b.name AS board, k.name AS col
       FROM m_kanban_cards c
       JOIN m_kanban_boards b ON b.id = c.board_id
       JOIN m_kanban_columns k ON k.id = c.column_id
      WHERE c.archived = 0 AND c.assignee_id = ?
      ORDER BY b.pos, k.pos, c.pos, c.id`,
    [userId],
  );
  return { count: rows.length, cards: rows.slice(0, 8).map((r) => ({ id: r.id, title: r.title, boardName: r.board, columnName: r.col })) };
}

// ---- boards -------------------------------------------------------------------------------------------------------------

export function createBoard(db: ModuleDb, now: Date, name: string, columns: string[]): string {
  return db.transaction(() => {
    const n = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_kanban_boards')?.n ?? 0;
    if (n >= MAX_BOARDS) throw new DashError('invalid', 'too many boards');
    const id = newId(now);
    db.run('INSERT INTO m_kanban_boards (id, name, pos, created_at) VALUES (?, ?, ?, ?)', [id, name, n, now.toISOString()]);
    columns.forEach((c, i) => {
      db.run('INSERT INTO m_kanban_columns (id, board_id, name, pos, wip) VALUES (?, ?, ?, ?, NULL)', [newId(now), id, c, i]);
    });
    return id;
  });
}

export function renameBoard(db: ModuleDb, id: string, name: string): void {
  if (db.run('UPDATE m_kanban_boards SET name = ? WHERE id = ?', [name, id]).changes === 0) throw notFound('board');
}

export function deleteBoard(db: ModuleDb, id: string): void {
  db.transaction(() => {
    if (db.run('DELETE FROM m_kanban_boards WHERE id = ?', [id]).changes === 0) return;
    db.run('DELETE FROM m_kanban_cards WHERE board_id = ?', [id]);
    db.run('DELETE FROM m_kanban_columns WHERE board_id = ?', [id]);
    const rest = db.all<{ id: string }>('SELECT id FROM m_kanban_boards ORDER BY pos, id');
    rest.forEach((b, i) => db.run('UPDATE m_kanban_boards SET pos = ? WHERE id = ?', [i, b.id]));
  });
}

// ---- columns ------------------------------------------------------------------------------------------------------------

const columnIds = (db: ModuleDb, boardId: string): string[] =>
  db.all<{ id: string }>('SELECT id FROM m_kanban_columns WHERE board_id = ? ORDER BY pos, id', [boardId]).map((r) => r.id);

const columnOf = (db: ModuleDb, id: string): ColRow => {
  const c = db.get<ColRow>('SELECT id, board_id, name, wip FROM m_kanban_columns WHERE id = ?', [id]);
  if (!c) throw notFound('column');
  return c;
};

export function addColumn(db: ModuleDb, now: Date, boardId: string, name: string, wip: number | null): string {
  if (!db.get('SELECT 1 AS x FROM m_kanban_boards WHERE id = ?', [boardId])) throw notFound('board');
  const n = columnIds(db, boardId).length;
  if (n >= MAX_COLUMNS) throw new DashError('invalid', 'too many columns');
  const id = newId(now);
  db.run('INSERT INTO m_kanban_columns (id, board_id, name, pos, wip) VALUES (?, ?, ?, ?, ?)', [id, boardId, name, n, wip]);
  return id;
}

export function updateColumn(db: ModuleDb, id: string, patch: { name?: string | undefined; wip?: number | null | undefined }): void {
  const cur = columnOf(db, id);
  db.run('UPDATE m_kanban_columns SET name = ?, wip = ? WHERE id = ?', [
    patch.name ?? cur.name,
    patch.wip === undefined ? cur.wip : patch.wip,
    id,
  ]);
}

export function moveColumn(db: ModuleDb, id: string, dir: 'left' | 'right'): void {
  const cur = columnOf(db, id);
  const order = shift(columnIds(db, cur.board_id), id, dir === 'left' ? -1 : 1);
  if (!order) return;
  order.forEach((cid, i) => db.run('UPDATE m_kanban_columns SET pos = ? WHERE id = ?', [i, cid]));
}

/** Removes a column; its open cards go to the end of the previous column (the next one for the first). The last column stays. */
export function deleteColumn(db: ModuleDb, id: string): void {
  db.transaction(() => {
    const cur = columnOf(db, id);
    const ids = columnIds(db, cur.board_id);
    if (ids.length <= 1) throw new DashError('invalid', 'a board needs at least one column');
    const i = ids.indexOf(id);
    const target = ids[i > 0 ? i - 1 : 1] as string;
    const tail = db.get<{ m: number | null }>('SELECT MAX(pos) AS m FROM m_kanban_cards WHERE column_id = ? AND archived = 0', [target])?.m ?? -1;
    const moved = db.all<{ id: string }>('SELECT id FROM m_kanban_cards WHERE column_id = ? AND archived = 0 ORDER BY pos, id', [id]);
    moved.forEach((c, k) => db.run('UPDATE m_kanban_cards SET column_id = ?, pos = ? WHERE id = ?', [target, tail + 1 + k, c.id]));
    db.run('DELETE FROM m_kanban_cards WHERE column_id = ?', [id]); // archived leftovers
    db.run('DELETE FROM m_kanban_columns WHERE id = ?', [id]);
    ids.filter((c) => c !== id).forEach((cid, k) => db.run('UPDATE m_kanban_columns SET pos = ? WHERE id = ?', [k, cid]));
  });
}

// ---- cards --------------------------------------------------------------------------------------------------------------

export interface CardInput {
  title: string;
  notes?: string | undefined;
  assigneeId?: string | null | undefined;
  due?: string | null | undefined;
  color?: CardColor | null | undefined;
}

export function createCard(db: ModuleDb, now: Date, columnId: string, input: CardInput, userId: string): string {
  return db.transaction(() => {
    const col = columnOf(db, columnId);
    const total = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_kanban_cards WHERE board_id = ? AND archived = 0', [col.board_id])?.n ?? 0;
    if (total >= MAX_CARDS_PER_BOARD) throw new DashError('invalid', 'too many cards on this board');
    const pos = (db.get<{ m: number | null }>('SELECT MAX(pos) AS m FROM m_kanban_cards WHERE column_id = ? AND archived = 0', [columnId])?.m ?? -1) + 1;
    const id = newId(now);
    const at = now.toISOString();
    db.run(
      `INSERT INTO m_kanban_cards (id, board_id, column_id, pos, title, notes, assignee_id, due, color, archived, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [id, col.board_id, columnId, pos, input.title, input.notes ?? '', input.assigneeId ?? null, input.due ?? null, input.color ?? null, userId, at, at],
    );
    return id;
  });
}

const cardRow = (db: ModuleDb, id: string): CardRow & { archived: number } => {
  const c = db.get<CardRow & { archived: number }>(
    'SELECT id, board_id, column_id, title, notes, assignee_id, due, color, archived FROM m_kanban_cards WHERE id = ?',
    [id],
  );
  if (!c || c.archived) throw notFound('card');
  return c;
};

export function updateCard(db: ModuleDb, now: Date, id: string, patch: { [K in keyof CardInput]?: CardInput[K] | undefined }): void {
  const c = cardRow(db, id);
  const pick = <T>(v: T | undefined, cur: T): T => (v === undefined ? cur : v);
  db.run('UPDATE m_kanban_cards SET title = ?, notes = ?, assignee_id = ?, due = ?, color = ?, updated_at = ? WHERE id = ?', [
    pick(patch.title, c.title),
    pick(patch.notes, c.notes),
    pick(patch.assigneeId, c.assignee_id),
    pick(patch.due, c.due),
    pick(patch.color, c.color),
    now.toISOString(),
    id,
  ]);
}

/** Moves a card; answers the column it landed in (null when the move was impossible and nothing changed). */
export function moveCard(db: ModuleDb, now: Date, id: string, dir: Dir): { columnId: string } | null {
  return db.transaction(() => {
    const c = cardRow(db, id);
    const cols = columnIds(db, c.board_id);
    const order = cols.map((cid) =>
      db.all<{ id: string }>('SELECT id FROM m_kanban_cards WHERE column_id = ? AND archived = 0 ORDER BY pos, id', [cid]).map((r) => r.id),
    );
    const plan = planMove(order, id, dir);
    if (!plan) return null;
    plan.order.forEach((ids, ci) => {
      const cid = cols[ci] as string;
      ids.forEach((card, pos) => db.run('UPDATE m_kanban_cards SET column_id = ?, pos = ? WHERE id = ?', [cid, pos, card]));
    });
    db.run('UPDATE m_kanban_cards SET updated_at = ? WHERE id = ?', [now.toISOString(), id]);
    return { columnId: cols[plan.toColumn] as string };
  });
}

export function deleteCard(db: ModuleDb, id: string): boolean {
  return db.run('DELETE FROM m_kanban_cards WHERE id = ?', [id]).changes > 0;
}

/** Archives a card; only a card in the last column of its board qualifies. */
export function archiveCard(db: ModuleDb, now: Date, id: string): void {
  const c = cardRow(db, id);
  const cols = columnIds(db, c.board_id);
  if (cols[cols.length - 1] !== c.column_id) throw new DashError('invalid', 'only cards in the last column can be archived');
  db.transaction(() => {
    db.run('UPDATE m_kanban_cards SET archived = 1, updated_at = ? WHERE id = ?', [now.toISOString(), id]);
    // Keep only the newest MAX_ARCHIVED_PER_BOARD archived cards per board.
    db.run(
      `DELETE FROM m_kanban_cards WHERE board_id = ? AND archived = 1 AND id NOT IN
         (SELECT id FROM m_kanban_cards WHERE board_id = ? AND archived = 1 ORDER BY updated_at DESC, id DESC LIMIT ?)`,
      [c.board_id, c.board_id, MAX_ARCHIVED_PER_BOARD],
    );
  });
}

export function archivedOf(db: ModuleDb): ArchivedDto[] {
  return db
    .all<{ id: string; board_id: string; title: string; updated_at: string }>(
      'SELECT id, board_id, title, updated_at FROM m_kanban_cards WHERE archived = 1 ORDER BY updated_at DESC, id DESC',
    )
    .map((r) => ({ id: r.id, boardId: r.board_id, title: r.title, archivedAt: r.updated_at }));
}

/** Puts an archived card back at the end of the board's first column. */
export function restoreCard(db: ModuleDb, now: Date, id: string): void {
  db.transaction(() => {
    const c = db.get<{ board_id: string; archived: number }>('SELECT board_id, archived FROM m_kanban_cards WHERE id = ?', [id]);
    if (!c || !c.archived) throw notFound('card');
    const first = columnIds(db, c.board_id)[0];
    if (!first) throw notFound('column');
    const pos = (db.get<{ m: number | null }>('SELECT MAX(pos) AS m FROM m_kanban_cards WHERE column_id = ? AND archived = 0', [first])?.m ?? -1) + 1;
    db.run('UPDATE m_kanban_cards SET archived = 0, column_id = ?, pos = ?, updated_at = ? WHERE id = ?', [first, pos, now.toISOString(), id]);
  });
}

export interface DatedCard { id: string; title: string; due: string; assigneeId: string | null; done: boolean }

/** Open cards with a due date; `done` = sits in the last column of its board. */
export function datedCards(db: ModuleDb): DatedCard[] {
  return db
    .all<{ id: string; title: string; due: string; assignee_id: string | null; last: number }>(
      `SELECT c.id AS id, c.title AS title, c.due AS due, c.assignee_id AS assignee_id,
              (c.column_id = (SELECT k.id FROM m_kanban_columns k WHERE k.board_id = c.board_id ORDER BY k.pos DESC, k.id DESC LIMIT 1)) AS last
         FROM m_kanban_cards c WHERE c.archived = 0 AND c.due IS NOT NULL ORDER BY c.due, c.id`,
    )
    .map((r) => ({ id: r.id, title: r.title, due: r.due, assigneeId: r.assignee_id, done: r.last === 1 }));
}
