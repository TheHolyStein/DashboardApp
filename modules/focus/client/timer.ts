import type { Translate } from '@dash/contract';
import { breakMinutes, type Phase, type Settings, type Snapshot } from '../manifest.js';

/** Shown before any snapshot arrives. Epoch '' and rev -1 are older than anything the server sends. */
export const IDLE_SNAPSHOT: Snapshot = {
  epoch: '',
  rev: -1,
  phase: 'idle',
  endsAt: null,
  pausedRemainingSec: null,
  completedToday: 0,
  round: 0,
};

/** Whole seconds left in a running or paused phase; 0 when idle. Rounds up so the last second reads 0:01, not 0:00. */
export function remainingSec(snap: Snapshot, nowMs: number): number {
  if (snap.endsAt !== null) return Math.max(0, Math.ceil((Date.parse(snap.endsAt) - nowMs) / 1000));
  return snap.pausedRemainingSec ?? 0;
}

/** The length of the current phase in seconds. A break is long when the completed round count is a positive multiple of `longEvery`. */
export function phaseTotalSec(snap: Snapshot, s: Settings): number {
  return (snap.phase === 'break' ? breakMinutes(snap.round, s) : s.workMin) * 60;
}

/** The translated name of a phase. */
export function phaseLabel(phase: Phase, t: Translate): string {
  switch (phase) {
    case 'work':
      return t('m.focus.work', 'Focus');
    case 'break':
      return t('m.focus.break', 'Break');
    case 'idle':
      return t('m.focus.ready', 'Ready');
  }
}

/** What the readout shows: the next focus length while idle, else the time left. */
export function displaySec(snap: Snapshot, s: Settings, nowMs: number): number {
  return snap.phase === 'idle' ? s.workMin * 60 : remainingSec(snap, nowMs);
}

/** Share of the phase still to run, 0..1 (1 when idle, a full ring). */
export function fractionOf(snap: Snapshot, s: Settings, nowMs: number): number {
  if (snap.phase === 'idle') return 1;
  const total = phaseTotalSec(snap, s);
  return total === 0 ? 0 : Math.min(1, Math.max(0, remainingSec(snap, nowMs) / total));
}

/** `m:ss` for a number of seconds. Digits are ASCII, so no locale is involved. */
export function mmss(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/**
 * Keeps the newer of two stamped values: a new server epoch always wins (a restart), within one epoch only a value
 * at least as new as the held one (`rev >=`). Late or reordered answers are ignored.
 */
export function accept<T extends { epoch: string; rev: number }>(held: T, incoming: T): T {
  return incoming.epoch !== held.epoch || incoming.rev >= held.rev ? incoming : held;
}
