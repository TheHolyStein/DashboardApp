import type { DecisionResult } from '../manifest.js';

/** The more recent of two results (by time, then id), so a late push never replaces a fresher answer. */
export function newest(a: DecisionResult | undefined, b: DecisionResult | undefined): DecisionResult | undefined {
  if (!a) return b;
  if (!b) return a;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  return a.id >= b.id ? a : b;
}

/** `[3, 5]` and `+1` as "3 + 5 + 1"; a negative modifier reads "3 + 5 - 1". */
export function breakdown(rolls: number[], modifier: number): string {
  const base = rolls.join(' + ');
  return modifier === 0 ? base : `${base} ${modifier > 0 ? '+' : '-'} ${Math.abs(modifier)}`;
}
