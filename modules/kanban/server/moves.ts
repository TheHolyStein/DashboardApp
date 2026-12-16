import type { Dir } from './model.js';

export interface MovePlan {
  /** New card order per column (ids), same column order as the input. */
  order: string[][];
  toColumn: number;
  toIndex: number;
}

/**
 * Plans moving one card. left/right: to the neighbouring column at the same row (clamped to the end); up/down: swap within
 * its column. Null when the card is unknown or the move leaves the board.
 */
export function planMove(order: readonly (readonly string[])[], cardId: string, dir: Dir): MovePlan | null {
  const col = order.findIndex((c) => c.includes(cardId));
  if (col < 0) return null;
  const next = order.map((c) => [...c]);
  const here = next[col];
  if (!here) return null;
  const idx = here.indexOf(cardId);
  if (dir === 'up' || dir === 'down') {
    const to = dir === 'up' ? idx - 1 : idx + 1;
    if (to < 0 || to >= here.length) return null;
    const other = here[to] as string;
    here[to] = cardId;
    here[idx] = other;
    return { order: next, toColumn: col, toIndex: to };
  }
  const target = col + (dir === 'left' ? -1 : 1);
  const dest = next[target];
  if (!dest) return null;
  here.splice(idx, 1);
  const at = Math.min(idx, dest.length);
  dest.splice(at, 0, cardId);
  return { order: next, toColumn: target, toIndex: at };
}

/** Moves `id` one step in `ids` (-1 earlier, +1 later); null at the edge. */
export function shift(ids: readonly string[], id: string, by: -1 | 1): string[] | null {
  const i = ids.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const out = [...ids];
  out[i] = out[j] as string;
  out[j] = id;
  return out;
}
