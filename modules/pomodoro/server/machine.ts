import type { Phase } from '../manifest.js';

/** The numbers of the active preset that the machine needs. */
export interface Params {
  workMin: number;
  shortMin: number;
  longMin: number;
  longEvery: number;
  autoBreak: boolean;
  autoWork: boolean;
}

export interface State {
  phase: Phase;
  /** True for a long break. */
  long: boolean;
  /** ISO-8601 UTC end of the running phase; null when idle, paused or waiting to start. */
  endsAt: string | null;
  /** Whole seconds left while paused (or waiting to start); null otherwise. */
  pausedRemainingSec: number | null;
  /** Length of the current phase in seconds (0 when idle). */
  totalSec: number;
  /** Completed work rounds since local midnight (reset by the caller, not by `step`). */
  completedToday: number;
  /** Completed work rounds, all time. A break is long when `round % longEvery === 0`. */
  round: number;
  /** Task label of the current and following rounds. */
  label: string | null;
}

export type Action =
  | { type: 'start'; label?: string | null }
  | { type: 'pause' | 'resume' | 'skip' | 'reset' | 'tick' };

/** A phase that ended, with its scheduled end (which may be before the tick that noticed it) and what it was. */
export type PhaseEvent = { type: 'work-ended' | 'break-ended'; atMs: number; minutes: number; label: string | null };

export const IDLE: State = {
  phase: 'idle',
  long: false,
  endsAt: null,
  pausedRemainingSec: null,
  totalSec: 0,
  completedToday: 0,
  round: 0,
  label: null,
};

/** Starts `phase` at `fromMs`; `waiting` leaves it unstarted (paused at its full length). `round` must already be counted. */
function startPhase(state: State, phase: 'work' | 'break', fromMs: number, p: Params, waiting = false): State {
  const long = phase === 'break' && state.round > 0 && state.round % p.longEvery === 0;
  return begin(state, phase, long, fromMs, p, waiting);
}

function begin(state: State, phase: 'work' | 'break', long: boolean, fromMs: number, p: Params, waiting: boolean): State {
  const minutes = phase === 'work' ? p.workMin : long ? p.longMin : p.shortMin;
  const totalSec = minutes * 60;
  return {
    ...state,
    phase,
    long,
    totalSec,
    endsAt: waiting ? null : new Date(fromMs + totalSec * 1000).toISOString(),
    pausedRemainingSec: waiting ? totalSec : null,
  };
}

/** A phase that ended longer ago than this was missed (server down): it is logged, but nothing chains on from it. */
export const STALE_MS = 2 * 60_000;

const idled = (state: State): State => ({ ...state, phase: 'idle', long: false, endsAt: null, pausedRemainingSec: null, totalSec: 0 });

/**
 * Pure transition of one user's timer. `now` is injected (host.now()). Actions that do not apply return the state
 * unchanged. `tick` ends every phase whose end has passed, one after another, each next phase starting at the
 * previous end (a slightly late tick does not shift the schedule). A phase that ended more than STALE_MS ago is
 * logged and then the timer goes idle: after an outage nothing is invented.
 */
export function step(state: State, action: Action, now: Date, p: Params): { state: State; events: PhaseEvent[] } {
  const nowMs = now.getTime();
  const unchanged = { state, events: [] as PhaseEvent[] };

  switch (action.type) {
    case 'start': {
      if (state.phase !== 'idle') return unchanged;
      const label = action.label === undefined ? state.label : action.label;
      return { state: startPhase({ ...state, label }, 'work', nowMs, p), events: [] };
    }

    case 'pause': {
      if (state.phase === 'idle' || state.endsAt === null) return unchanged;
      const left = Math.max(0, Math.ceil((Date.parse(state.endsAt) - nowMs) / 1000));
      return { state: { ...state, endsAt: null, pausedRemainingSec: left }, events: [] };
    }

    case 'resume': {
      if (state.phase === 'idle' || state.endsAt !== null || state.pausedRemainingSec === null) return unchanged;
      const endsAt = new Date(nowMs + state.pausedRemainingSec * 1000).toISOString();
      return { state: { ...state, endsAt, pausedRemainingSec: null }, events: [] };
    }

    case 'skip':
      // Skipping is not a completed round: no count, no session, no event. Work skips to a short break.
      if (state.phase === 'idle') return unchanged;
      return {
        state: state.phase === 'work' ? begin(state, 'break', false, nowMs, p, false) : startPhase(state, 'work', nowMs, p),
        events: [],
      };

    case 'reset':
      // The label belongs to the round it was typed for: it ends with a reset.
      return { state: { ...idled(state), label: null }, events: [] };

    case 'tick': {
      let cur = state;
      const events: PhaseEvent[] = [];
      while (cur.endsAt !== null && nowMs >= Date.parse(cur.endsAt)) {
        const endMs = Date.parse(cur.endsAt);
        const minutes = Math.round(cur.totalSec / 60);
        const stale = nowMs - endMs > STALE_MS;
        if (cur.phase === 'work') {
          events.push({ type: 'work-ended', atMs: endMs, minutes, label: cur.label });
          const counted = { ...cur, round: cur.round + 1, completedToday: cur.completedToday + 1 };
          cur = stale ? idled(counted) : startPhase(counted, 'break', endMs, p, !p.autoBreak);
        } else {
          events.push({ type: 'break-ended', atMs: endMs, minutes, label: cur.label });
          cur = p.autoWork && !stale ? startPhase(cur, 'work', endMs, p) : idled(cur);
        }
      }
      return { state: cur, events };
    }
  }
}
