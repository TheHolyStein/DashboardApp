import type { Translate } from '@dash/contract';
import type { Mine, Snapshot } from '../manifest.js';

/** Shown before any snapshot arrives. Epoch '' and rev -1 are older than anything the server sends. */
export const IDLE_SNAPSHOT: Snapshot = {
  epoch: '',
  rev: -1,
  phase: 'idle',
  long: false,
  endsAt: null,
  pausedRemainingSec: null,
  totalSec: 25 * 60,
  completedToday: 0,
  round: 0,
  goal: 8,
};

/** Shown until `GET /mine` answers. */
export const IDLE_MINE: Mine = {
  epoch: '',
  rev: -1,
  label: null,
  preset: { id: 'classic', name: 'Classic', workMin: 25, shortMin: 5, longMin: 15, longEvery: 4, autoBreak: false, autoWork: false, goal: 8 },
  sound: { kind: 'bell', volume: 60, tick: false },
};

/** Whole seconds left in a running or paused phase; 0 when idle. Rounds up so the last second reads 0:01, not 0:00. */
export function remainingSec(snap: Snapshot, nowMs: number): number {
  if (snap.endsAt !== null) return Math.max(0, Math.ceil((Date.parse(snap.endsAt) - nowMs) / 1000));
  return snap.pausedRemainingSec ?? 0;
}

/** What the readout shows: the next focus length while idle, else the time left. */
export function displaySec(snap: Snapshot, nowMs: number): number {
  return snap.phase === 'idle' ? snap.totalSec : remainingSec(snap, nowMs);
}

/** Share of the phase still to run, 0..1 (1 when idle, a full ring). */
export function fractionOf(snap: Snapshot, nowMs: number): number {
  if (snap.phase === 'idle') return 1;
  return snap.totalSec === 0 ? 0 : Math.min(1, Math.max(0, remainingSec(snap, nowMs) / snap.totalSec));
}

/** A phase that is set up but not started (auto-start breaks off): paused at its full length. */
export function isWaiting(snap: Snapshot): boolean {
  return snap.phase !== 'idle' && snap.endsAt === null && snap.pausedRemainingSec === snap.totalSec;
}

/** The translated name of the current phase. */
export function phaseLabel(snap: Snapshot, t: Translate): string {
  if (snap.phase === 'work') return t('m.pomodoro.work', 'Focus');
  if (snap.phase === 'break') return snap.long ? t('m.pomodoro.longBreak', 'Long break') : t('m.pomodoro.break', 'Break');
  return t('m.pomodoro.ready', 'Ready');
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

const END_SLACK_MS = 2000;

/**
 * True when `next` follows a phase of `prev` that ran to its end (as opposed to a skip or reset): the phase changed
 * or a round was counted, and the old end time had been reached (within a small slack for clock differences).
 */
export function phaseEnded(prev: Snapshot, next: Snapshot, nowMs: number): boolean {
  if (prev.epoch === '' || prev.endsAt === null || prev.phase === 'idle') return false;
  const changed = prev.phase !== next.phase || prev.round !== next.round;
  return changed && nowMs >= Date.parse(prev.endsAt) - END_SLACK_MS;
}
