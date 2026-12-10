import type { Phase, Settings } from '../manifest.js';

export type { Phase };

export interface State {
  phase: Phase;
  /** ISO-8601 UTC end of the running phase; null when idle or paused. */
  endsAt: string | null;
  /** Whole seconds left while paused; null when not paused. */
  pausedRemainingSec: number | null;
  /** Completed work rounds since local midnight (reset by the caller, not by `step`). */
  completedToday: number;
  /** Completed work rounds, all time. A break is long when `round % longEvery === 0`. */
  round: number;
}

export type Action = { type: 'start' | 'pause' | 'resume' | 'skip' | 'reset' | 'tick' };

/** A phase that ended, with the instant it ended (its scheduled end, which may be before the tick that noticed it). */
export type PhaseEvent = { type: 'work-ended' | 'break-ended'; atMs: number };

export const IDLE: State = { phase: 'idle', endsAt: null, pausedRemainingSec: null, completedToday: 0, round: 0 };

const MINUTE_MS = 60_000;

/** Starts `phase` at `fromMs` with its length from the settings. The break length depends on the current round. */
function startPhase(state: State, phase: 'work' | 'break', fromMs: number, s: Settings): State {
  const minutes =
    phase === 'work' ? s.workMin : state.round > 0 && state.round % s.longEvery === 0 ? s.longBreakMin : s.breakMin;
  return { ...state, phase, endsAt: new Date(fromMs + minutes * MINUTE_MS).toISOString(), pausedRemainingSec: null };
}

/**
 * Pure transition of one user's timer. `now` is injected by the caller (host.now()). Actions that do not apply to
 * the current state return the state unchanged. `tick` ends every phase whose end has passed, one after another,
 * each new phase starting at the previous end (so a late tick does not shift the schedule).
 */
export function step(
  state: State,
  action: Action,
  now: Date,
  s: Settings,
): { state: State; events: PhaseEvent[] } {
  const nowMs = now.getTime();
  const unchanged = { state, events: [] as PhaseEvent[] };

  switch (action.type) {
    case 'start':
      if (state.phase !== 'idle') return unchanged;
      return { state: startPhase(state, 'work', nowMs, s), events: [] };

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
      // Skipping a focus round does not count it: no round, no session, no event.
      if (state.phase === 'idle') return unchanged;
      return {
        state: startPhase(state, state.phase === 'work' ? 'break' : 'work', nowMs, s),
        events: [],
      };

    case 'reset':
      return { state: { ...state, phase: 'idle', endsAt: null, pausedRemainingSec: null }, events: [] };

    case 'tick': {
      let cur = state;
      const events: PhaseEvent[] = [];
      while (cur.endsAt !== null && nowMs >= Date.parse(cur.endsAt)) {
        const endMs = Date.parse(cur.endsAt);
        if (cur.phase === 'work') {
          events.push({ type: 'work-ended', atMs: endMs });
          cur = startPhase({ ...cur, round: cur.round + 1, completedToday: cur.completedToday + 1 }, 'break', endMs, s);
        } else {
          events.push({ type: 'break-ended', atMs: endMs });
          cur = s.autoStartNext
            ? startPhase(cur, 'work', endMs, s)
            : { ...cur, phase: 'idle', endsAt: null, pausedRemainingSec: null };
        }
      }
      return { state: cur, events };
    }
  }
}
