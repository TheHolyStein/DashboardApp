import type { RunItem, TemplateItem } from './types.js';

/** Counts tickable items (section headers excluded). */
export function progress(items: readonly RunItem[]): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const it of items) {
    if (it.section) continue;
    total += 1;
    if (it.doneAt) done += 1;
  }
  return { done, total };
}

/** Run items are a copy: later template edits never reach a running run. */
export function snapshotItems(items: readonly TemplateItem[]): RunItem[] {
  return items.map((i) => ({ id: i.id, label: i.label, section: i.section, doneBy: null, doneAt: null }));
}

export function durationSec(startedAt: string, finishedAt: string): number {
  return Math.max(0, Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000));
}

/** Swap one position; out-of-range moves return the same order. */
export function moveBy<T>(list: readonly T[], index: number, dir: 'up' | 'down'): T[] {
  const to = dir === 'up' ? index - 1 : index + 1;
  const out = [...list];
  if (index < 0 || index >= out.length || to < 0 || to >= out.length) return out;
  const a = out[index] as T;
  out[index] = out[to] as T;
  out[to] = a;
  return out;
}
