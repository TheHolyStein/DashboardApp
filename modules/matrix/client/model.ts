import { QUADRANTS, type ItemList, type Quadrant, type QuadrantSummary, type Snapshot, type WireItem } from '../manifest.js';

/** Open items of one quadrant, oldest first (the order the server lists them). */
export const openIn = (items: readonly WireItem[], q: Quadrant): WireItem[] => items.filter((i) => i.quadrant === q && !i.done);

/** The same summary the server pushes, built from a loaded list (a private matrix's tile for its owner). */
export function summarise(items: readonly WireItem[]): Record<Quadrant, QuadrantSummary> {
  const out = {} as Record<Quadrant, QuadrantSummary>;
  for (const q of QUADRANTS) {
    const open = openIn(items, q);
    out[q] = { count: open.length, top: open[0]?.title ?? null };
  }
  return out;
}

/** A loaded list or pushed snapshot replaces the held one only when it is not older (a new epoch always wins). */
export function newer<T extends { epoch: string; rev: number }>(held: T | null | undefined, incoming: T): T {
  if (!held || held.epoch !== incoming.epoch) return incoming;
  return incoming.rev >= held.rev ? incoming : held;
}

export type { ItemList, Snapshot };
