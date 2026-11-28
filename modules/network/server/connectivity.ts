import { decideOnline } from './probe.js';

export interface ConnState {
  online: boolean;
  /** ISO time the current online/offline state began (first failed or recovered probe of the deciding streak). */
  since: string;
}

export interface Tracker {
  /** Last outcomes, oldest first (kept short). Not persisted. */
  history: boolean[];
  /** Time of the first outcome of the current run of equal outcomes. */
  streakStart: string;
}

export interface StepResult {
  state: ConnState;
  tracker: Tracker;
  flipped: boolean;
}

/** Feeds one probe outcome into the tracker; flips the state only on a decided change. */
export function step(state: ConnState, tracker: Tracker, ok: boolean, nowIso: string): StepResult {
  const prev = tracker.history[tracker.history.length - 1];
  const history = [...tracker.history, ok].slice(-3);
  const next: Tracker = { history, streakStart: prev === ok ? tracker.streakStart : nowIso };
  const decision = decideOnline(history);
  if (decision === 'unchanged' || decision === state.online) return { state, tracker: next, flipped: false };
  return { state: { online: decision, since: next.streakStart }, tracker: next, flipped: true };
}
