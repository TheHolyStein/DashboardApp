import type { PatternId, Settings } from '../manifest.js';

export type Phase = 'inhale' | 'hold' | 'exhale' | 'rest';
/** Seconds of [inhale, hold after in, exhale, hold after out]. */
export type Timing = readonly [number, number, number, number];

export function timingOf(pattern: PatternId, s: Pick<Settings, 'customInhale' | 'customHold' | 'customExhale' | 'customRest'>): Timing {
  switch (pattern) {
    case 'box':
      return [4, 4, 4, 4];
    case 'relax':
      return [4, 7, 8, 0];
    case 'calm':
      return [5, 0, 5, 0];
    case 'custom':
      return [s.customInhale, s.customHold, s.customExhale, s.customRest];
  }
}

export type Step = {
  phase: Phase;
  /** Whole seconds left in this phase, counting down to 1. */
  count: number;
  /** Circle size 0..1 (0 = small, 1 = full). */
  scale: number;
};

const PHASES: readonly Phase[] = ['inhale', 'hold', 'exhale', 'rest'];

/** Where a session is `elapsedSec` after its start. Zero-length phases are skipped. */
export function stepAt(timing: Timing, elapsedSec: number): Step {
  const cycle = timing.reduce((a, b) => a + b, 0);
  let at = cycle > 0 ? Math.max(0, elapsedSec) % cycle : 0;
  for (let i = 0; i < 4; i++) {
    const len = timing[i] ?? 0;
    if (len === 0) continue;
    if (at < len) {
      const p = at / len;
      const scale = i === 0 ? p : i === 1 ? 1 : i === 2 ? 1 - p : 0;
      return { phase: PHASES[i] ?? 'inhale', count: Math.ceil(len - at), scale };
    }
    at -= len;
  }
  return { phase: 'inhale', count: 1, scale: 0 };
}

export function mmss(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
