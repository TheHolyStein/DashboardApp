// Moon phase, illumination, rise/set and the next full and new moon, computed locally with suncalc.
// No network and no clock of its own: every function takes the instant it works for.
import { getMoonIllumination, getMoonTimes } from 'suncalc';
import type { MoonBase, PhaseName } from '../manifest.js';

const HOUR_MS = 3_600_000;
/** Look-ahead for the next principal phase: a synodic month is about 29.5 days. */
const SEARCH_HOURS = 40 * 24;
/** Half-width of the window in which a near-principal phase is named as that phase. */
const WINDOW = 0.03;
const EPS = 1e-9;

const round4 = (v: number): number => Math.round(v * 10_000) / 10_000;

/** Phase 0 is new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
export function phaseName(phase: number): PhaseName {
  const p = ((phase % 1) + 1) % 1;
  const near = (target: number): boolean => Math.abs(p - target) <= WINDOW + EPS;
  if (p <= WINDOW + EPS || p >= 1 - WINDOW - EPS) return 'new';
  if (near(0.25)) return 'first-quarter';
  if (near(0.5)) return 'full';
  if (near(0.75)) return 'last-quarter';
  if (p < 0.25) return 'waxing-crescent';
  if (p < 0.5) return 'waxing-gibbous';
  if (p < 0.75) return 'waning-gibbous';
  return 'waning-crescent';
}

/** Phase (0..1, 0 = new) and lit fraction at an instant, rounded for stable snapshots. */
export function phaseAt(at: Date): { phase: number; illumination: number } {
  const { phase, fraction } = getMoonIllumination(at);
  return { phase: round4(phase), illumination: round4(fraction) };
}

/** Signed distance of the phase from `target`, in [-0.5, 0.5): negative before it, zero at it. */
const signedFromTarget = (at: Date, target: number): number => {
  const { phase } = getMoonIllumination(at);
  return ((phase - target + 1.5) % 1) - 0.5;
};

/** The first instant after `at` when the phase reaches `target` (0 new, 0.5 full), refined to the millisecond. */
function nextPhase(at: Date, target: number): string {
  const start = at.getTime();
  let prevT = start;
  let prev = signedFromTarget(at, target);
  for (let k = 1; k <= SEARCH_HOURS; k++) {
    const t = start + k * HOUR_MS;
    const cur = signedFromTarget(new Date(t), target);
    if (prev < 0 && cur >= 0) {
      let lo = prevT;
      let hi = t;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        if (signedFromTarget(new Date(mid), target) < 0) lo = mid;
        else hi = mid;
      }
      return new Date(hi).toISOString();
    }
    prevT = t;
    prev = cur;
  }
  throw new Error(`no phase ${target} within ${SEARCH_HOURS} hours`);
}

/** Phase-only values: no location needed. */
export function moonCore(at: Date): Omit<MoonBase, 'rise' | 'set'> {
  const { phase, illumination } = phaseAt(at);
  return {
    phase,
    illumination,
    name: phaseName(phase),
    nextFull: nextPhase(at, 0.5),
    nextNew: nextPhase(at, 0),
  };
}

const iso = (d: Date | undefined | null): string | null =>
  d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;

/** Everything the tile shows for a home location. Rise and set are for the UTC day of `at`. */
export function moonInfo(at: Date, lat: number, lon: number): MoonBase {
  // suncalc's fourth argument is the observer's UTC offset in minutes: 0 selects the UTC calendar day.
  const times = getMoonTimes(at, lat, lon, 0);
  return { ...moonCore(at), rise: iso(times.rise), set: iso(times.set) };
}

/** Days of the UTC month containing `at`, with the phase sampled at 12:00 UTC. */
export function monthPhases(at: Date): Array<{ date: string; phase: number; illumination: number; name: PhaseName }> {
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth();
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const out: Array<{ date: string; phase: number; illumination: number; name: PhaseName }> = [];
  for (let d = 1; d <= days; d++) {
    const { phase, illumination } = phaseAt(new Date(Date.UTC(y, m, d, 12)));
    const date = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    out.push({ date, phase, illumination, name: phaseName(phase) });
  }
  return out;
}
