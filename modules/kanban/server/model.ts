/** Pure types and constants shared by server and client (no runtime imports). */

export const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'violet'] as const;
export type CardColor = (typeof COLORS)[number];
export const DIRS = ['left', 'right', 'up', 'down'] as const;
export type Dir = (typeof DIRS)[number];

export const MAX_BOARDS = 10;
export const MAX_COLUMNS = 12;
export const MAX_CARDS_PER_BOARD = 500;
export const MAX_WIP = 99;

export interface CardDto {
  id: string;
  title: string;
  notes: string;
  assigneeId: string | null;
  /** Local calendar date `YYYY-MM-DD`, or null. */
  due: string | null;
  color: CardColor | null;
}
export interface ColumnDto {
  id: string;
  name: string;
  wip: number | null;
  cards: CardDto[];
}
export interface BoardDto {
  id: string;
  name: string;
  columns: ColumnDto[];
}
/** The household snapshot (module-wide): every board, columns in order, open cards in order. Archived cards are not included. */
export interface KanbanSnapshot {
  boards: BoardDto[];
}
export interface MineDto {
  count: number;
  cards: Array<{ id: string; title: string; boardName: string; columnName: string }>;
}

export const MAX_ARCHIVED_PER_BOARD = 200;
export interface ArchivedDto {
  id: string;
  boardId: string;
  title: string;
  archivedAt: string;
}
