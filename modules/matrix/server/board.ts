import { QUADRANTS, type Quadrant, type Snapshot, type WireItem } from '../manifest.js';

export interface ItemRow {
  id: string;
  board_id: string;
  quadrant: string;
  title: string;
  note: string;
  done: number;
  done_at: string | null;
  created_at: string;
}

export const SHARED = 'shared';
/** `shared`, or the private matrix of the instance owner (`user:<id>`). */
export const boardIdFor = (kind: 'shared' | 'private', ownerId: string): string => (kind === 'shared' ? SHARED : `user:${ownerId}`);
/** A private matrix is only ever the owner's. */
export const canUseBoard = (boardId: string, userId: string): boolean => boardId === SHARED || boardId === `user:${userId}`;

const asQuadrant = (q: string): Quadrant => QUADRANTS.find((k) => k === q) ?? 'do';

export const wireOf = (row: ItemRow): WireItem => ({
  id: row.id,
  quadrant: asQuadrant(row.quadrant),
  title: row.title,
  note: row.note,
  done: row.done === 1,
  doneAt: row.done_at,
  createdAt: row.created_at,
});

/** Snapshot from the open rows (oldest first). A private matrix carries no data at all. */
export function snapshotOf(
  stamp: { epoch: string; rev: number },
  visibility: 'shared' | 'private',
  openRows: ItemRow[],
): Snapshot {
  const quadrants = Object.fromEntries(QUADRANTS.map((q) => [q, { count: 0, top: null as string | null }])) as Snapshot['quadrants'];
  const hidden = visibility === 'private';
  if (!hidden) {
    for (const row of openRows) {
      const q = quadrants[asQuadrant(row.quadrant)];
      q.count += 1;
      q.top ??= row.title;
    }
  }
  return { ...stamp, visibility, hidden, quadrants };
}
