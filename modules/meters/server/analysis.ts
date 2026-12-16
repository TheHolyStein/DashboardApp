import { costCents, mulDiv } from './decimal.js';
import { addMonths, localParts, monthKey, monthStart } from './zone.js';
import type { MonthPoint } from '../manifest.js';

export const DAY_MS = 86_400_000;
const YEAR_DAYS = 365;

/** A reading: `milli` = value in thousandths of the unit. */
export interface Rd {
  id: string;
  atMs: number;
  milli: number;
  replaced: boolean;
}

/** Consumption between two readings, spread evenly over time. A replaced reading starts a new baseline: no segment before it. */
interface Seg {
  from: number;
  to: number;
  delta: number;
}

export function segmentsOf(rs: Rd[]): Seg[] {
  const out: Seg[] = [];
  for (let i = 1; i < rs.length; i++) {
    const a = rs[i - 1] as Rd;
    const b = rs[i] as Rd;
    if (b.replaced) continue;
    out.push({ from: a.atMs, to: b.atMs, delta: Math.max(0, b.milli - a.milli) });
  }
  return out;
}

/** Consumption (thousandths) over [from, to) and how many ms of that range the readings cover. Linear interpolation inside each segment. */
export function consumedBetween(segs: Seg[], from: number, to: number): { milli: number; coveredMs: number } {
  let milli = 0;
  let coveredMs = 0;
  for (const seg of segs) {
    if (seg.to === seg.from) {
      if (seg.to >= from && seg.to < to) milli += seg.delta;
      continue;
    }
    const s = Math.max(seg.from, from);
    const e = Math.min(seg.to, to);
    if (e <= s) continue;
    const span = seg.to - seg.from;
    milli += mulDiv(seg.delta, e - seg.from, span) - mulDiv(seg.delta, s - seg.from, span);
    coveredMs += e - s;
  }
  return { milli, coveredMs };
}

/** Consumption since the previous reading, per reading (null for the first one and after a replacement). */
export function deltasOf(rs: Rd[]): Array<number | null> {
  return rs.map((r, i) => (i === 0 || r.replaced ? null : Math.max(0, r.milli - (rs[i - 1] as Rd).milli)));
}

export interface Analysis {
  months: MonthPoint[];
  monthMilli: number | null;
  avgPerDayMilli: number | null;
  projectedYearMilli: number | null;
  projectedYearCostCents: number | null;
  basisDays: number;
}

export interface Pricing {
  priceE4: number | null;
  baseFeeCents: number;
}

/** Cost of `milli`; the base fee counts in proportion to `feeShare` (covered part of the month, 0..1 as num/den). */
const costOf = (milli: number, p: Pricing, feeNum = 1, feeDen = 1): number | null =>
  p.priceE4 === null && p.baseFeeCents === 0
    ? null
    : (p.priceE4 === null ? 0 : costCents(milli, p.priceE4)) + mulDiv(p.baseFeeCents, feeNum, feeDen);

/** `rs` sorted by time. Months are calendar months of `zone`; the last 12 end with the current one. */
export function analyse(rs: Rd[], pricing: Pricing, nowMs: number, zone: string): Analysis {
  const segs = segmentsOf(rs);
  const cur = localParts(nowMs, zone);

  const months: MonthPoint[] = [];
  for (let i = 11; i >= 0; i--) {
    const ym = addMonths(cur.year, cur.month, -i);
    const next = addMonths(ym.year, ym.month, 1);
    const start = monthStart(ym.year, ym.month, zone);
    const end = monthStart(next.year, next.month, zone);
    const { milli, coveredMs } = consumedBetween(segs, start, end);
    const has = coveredMs > 0 || milli > 0;
    months.push({
      month: monthKey(ym.year, ym.month),
      milli: has ? milli : null,
      costCents: has ? costOf(milli, pricing, Math.min(coveredMs, end - start), end - start) : null,
      partial: coveredMs < end - start,
    });
  }

  // Basis for the average and projection: the last 365 days before the newest reading (or all there is).
  let avg: number | null = null;
  let projected: number | null = null;
  let projectedCost: number | null = null;
  let basisDays = 0;
  let windowMilli = 0;
  let windowCovered = 0;
  const last = rs[rs.length - 1];
  const first = rs[0];
  if (first && last && rs.length >= 2) {
    const start = Math.max(first.atMs, last.atMs - YEAR_DAYS * DAY_MS);
    const w = consumedBetween(segs, start, last.atMs + 1);
    if (w.coveredMs >= DAY_MS) {
      windowMilli = w.milli;
      windowCovered = w.coveredMs;
      basisDays = Math.min(YEAR_DAYS, Math.floor(w.coveredMs / DAY_MS));
      avg = mulDiv(w.milli, DAY_MS, w.coveredMs);
      projected = mulDiv(w.milli, YEAR_DAYS * DAY_MS, w.coveredMs);
      projectedCost = costOf(projected, { priceE4: pricing.priceE4, baseFeeCents: 0 });
      if (projectedCost !== null || pricing.baseFeeCents > 0) projectedCost = (projectedCost ?? 0) + 12 * pricing.baseFeeCents;
    }
  }

  // This month so far: what the readings cover, plus the recent average from the last reading up to now.
  let monthMilli: number | null = null;
  if (last) {
    const start = monthStart(cur.year, cur.month, zone);
    const part = consumedBetween(segs, start, nowMs + 1);
    let total = part.milli;
    let known = part.coveredMs > 0 || part.milli > 0;
    if (windowCovered > 0 && nowMs > last.atMs) {
      total += mulDiv(windowMilli, nowMs - Math.max(last.atMs, start), windowCovered);
      known = true;
    }
    monthMilli = known ? total : null;
  }

  return { months, monthMilli, avgPerDayMilli: avg, projectedYearMilli: projected, projectedYearCostCents: projectedCost, basisDays };
}
