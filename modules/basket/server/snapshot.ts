import type { ModuleDb } from '@dash/contract';
import { guessCategory, mergeNeeds, normalizeUnit, type NeedRow, type Unit } from '@dash/module-kit/food';
import { anywayKeys, liveItems, offGroups, stateRows, type ItemRow, type TripRow } from './items.js';
import type { Need, Stock, TripRange } from './needs.js';
import { subtractStock, type Have } from './stock.js';

export interface BasketGroup {
  id: string;
  title: string;
  date: string;
  on: boolean;
  createdBy: string | null;
  needs: Need[];
}

export interface BasketRow {
  key: string;
  name: string;
  qty: number | null;
  qtyMax: number | null;
  unit: Unit | null;
  category: string;
  done: boolean;
  doneBy: string | null;
  sources: Array<{ groupId: string; title: string }>;
  createdBy: string[];
  manualId: string | null;
  /** What the pantry holds of it; `qty: null` = has some, amount unknown. Null when the pantry has none (or in a unit that cannot be compared). */
  have: Have | null;
  /** The pantry covers the whole need: shown under "At home" unless bought anyway. */
  atHome: boolean;
  /** Covered by the pantry, but kept on the list for this trip. */
  anyway: boolean;
}

/** The module-wide push: grant-neutral change marker (no provider data), see `pushSnapshot`. */
export interface BasketSnapshot {
  rev: number;
  openManual: number;
}

export interface BasketView {
  trip: { preset: string; fromDate: string; toDate: string };
  groups: BasketGroup[];
  rows: BasketRow[];
  failed: string[];
  /** The pantry did not answer: nothing was subtracted. */
  pantryFailed: boolean;
}

/** One merge input: a provider need or a manual item, with the keys a tick on it writes. */
interface Part extends NeedRow {
  need: Need | null;
  item: ItemRow | null;
  category: string;
}

export function buildView(
  db: ModuleDb,
  trip: TripRow,
  range: TripRange,
  needs: Need[],
  failed: string[],
  stock: Stock[] = [],
  pantryFailed = false,
): BasketView {
  const off = new Set(offGroups(db));
  const anyway = new Set(anywayKeys(db));
  const state = new Map(stateRows(db).map((s) => [s.key, s]));

  const byGroup = new Map<string, BasketGroup>();
  for (const need of needs) {
    let g = byGroup.get(need.groupId);
    if (!g) {
      g = { id: need.groupId, title: need.groupTitle, date: need.groupDate, on: !off.has(need.groupId), createdBy: need.createdBy, needs: [] };
      byGroup.set(need.groupId, g);
    }
    g.needs.push(need);
  }
  const groups = [...byGroup.values()].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

  const parts = collectParts(db, needs, off);

  const rows: BasketRow[] = mergeNeeds(parts).map((m) => {
    const groupIds = new Set<string>();
    const sources: BasketRow['sources'] = [];
    const makers = new Set<string>();
    let doneBy: string | null = null;
    let done = true;
    for (const p of m.parts) {
      const tick = p.need ? state.get(p.need.key) : undefined;
      const ticked = p.need ? tick?.done === 1 : p.item?.done === 1;
      if (!ticked) done = false;
      else doneBy ??= (p.need ? tick?.done_by : p.item?.done_by) ?? null;
      const by = p.need ? p.need.createdBy : p.item?.created_by;
      if (by) makers.add(by);
      if (p.need && !groupIds.has(p.need.groupId)) {
        groupIds.add(p.need.groupId);
        sources.push({ groupId: p.need.groupId, title: p.need.groupTitle });
      }
    }
    const left = subtractStock(m, stock);
    const keep = left.covered && anyway.has(m.key); // bought anyway: the full need stays
    return {
      key: m.key,
      name: m.name,
      qty: keep ? m.qty : left.qty,
      qtyMax: keep ? m.qtyMax : left.qtyMax,
      unit: m.unit,
      category: m.parts[0]!.category,
      done,
      doneBy: done ? doneBy : null,
      sources,
      createdBy: [...makers],
      manualId: m.parts.find((p) => p.item)?.item?.id ?? null,
      have: left.have,
      atHome: left.covered && !keep,
      anyway: keep,
    };
  });

  return { trip: { preset: trip.preset, fromDate: range.fromDate, toDate: range.toDate }, groups, rows, failed, pantryFailed };
}

/** Merge inputs: needs of groups that are on, then the live manual items. */
function collectParts(db: ModuleDb, needs: Need[], off: Set<string>): Part[] {
  const parts: Part[] = [];
  for (const n of needs) {
    if (off.has(n.groupId)) continue;
    parts.push({ name: n.name, qty: n.qty, qtyMax: n.qtyMax, unit: n.unit ? normalizeUnit(n.unit) : null, need: n, item: null, category: n.category ?? guessCategory(n.name) });
  }
  for (const item of liveItems(db)) {
    parts.push({ name: item.name, qty: item.qty, qtyMax: null, unit: item.unit, need: null, item, category: item.category });
  }
  return parts;
}

/** The part keys a tick on a merged row (or on a single need key) writes: need keys and manual item ids. Null when unknown. */
export function partsOf(db: ModuleDb, key: string, needs: Need[]): { needKeys: string[]; itemIds: string[] } | null {
  const row = mergeNeeds(collectParts(db, needs, new Set(offGroups(db)))).find((m) => m.key === key);
  if (row) {
    return {
      needKeys: row.parts.flatMap((p) => (p.need ? [p.need.key] : [])),
      itemIds: row.parts.flatMap((p) => (p.item ? [p.item.id] : [])),
    };
  }
  return needs.some((n) => n.key === key) ? { needKeys: [key], itemIds: [] } : null;
}
