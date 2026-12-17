import { describe, expect, it } from 'vitest';
import { IDLE, step, type Params, type State } from '../server/machine.js';

const T0 = Date.parse('2026-01-01T12:00:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms);
const P: Params = { workMin: 25, shortMin: 5, longMin: 15, longEvery: 4, autoBreak: true, autoWork: false };
const run = (s: State, type: 'start' | 'pause' | 'resume' | 'skip' | 'reset' | 'tick', ms: number, p = P) => step(s, { type }, at(ms), p);

describe('step', () => {
  it('start sets a work phase with totalSec and the label', () => {
    const { state } = step(IDLE, { type: 'start', label: 'Report' }, at(0), P);
    expect(state).toMatchObject({ phase: 'work', totalSec: 1500, label: 'Report', endsAt: at(25 * MIN).toISOString() });
    expect(step(state, { type: 'start' }, at(1), P).state).toBe(state);
  });

  it('start without a label keeps the old one, null clears it', () => {
    const s = { ...IDLE, label: 'Old' };
    expect(step(s, { type: 'start' }, at(0), P).state.label).toBe('Old');
    expect(step(s, { type: 'start', label: null }, at(0), P).state.label).toBeNull();
  });

  it('pause and resume keep the remainder', () => {
    const w = run(IDLE, 'start', 0).state;
    const p = run(w, 'pause', 10 * MIN).state;
    expect(p).toMatchObject({ endsAt: null, pausedRemainingSec: 15 * 60 });
    expect(run(p, 'resume', 20 * MIN).state.endsAt).toBe(at(35 * MIN).toISOString());
    expect(run(IDLE, 'pause', 0).state).toBe(IDLE);
  });

  it('work end counts the round, starts a short break and emits work-ended with the label', () => {
    const w = step(IDLE, { type: 'start', label: 'X' }, at(0), P).state;
    const { state, events } = run(w, 'tick', 26 * MIN);
    expect(events).toEqual([{ type: 'work-ended', atMs: T0 + 25 * MIN, minutes: 25, label: 'X' }]);
    expect(state).toMatchObject({ phase: 'break', long: false, round: 1, completedToday: 1, totalSec: 300, endsAt: at(30 * MIN).toISOString() });
  });

  it('every longEvery-th break is long', () => {
    const s: State = { ...IDLE, round: 3 };
    const w = run(s, 'start', 0).state;
    expect(run(w, 'tick', 25 * MIN).state).toMatchObject({ long: true, totalSec: 900 });
  });

  it('with auto-start breaks off the break waits, paused at its full length', () => {
    const w = run(IDLE, 'start', 0, { ...P, autoBreak: false }).state;
    const { state } = run(w, 'tick', 26 * MIN, { ...P, autoBreak: false });
    expect(state).toMatchObject({ phase: 'break', endsAt: null, pausedRemainingSec: 300, totalSec: 300 });
    expect(run(state, 'tick', 90 * MIN, { ...P, autoBreak: false }).events).toEqual([]);
  });

  it('break end goes idle, or starts work at the break end with auto-start work', () => {
    const w = run(IDLE, 'start', 0).state;
    const b = run(w, 'tick', 26 * MIN).state; // break 25..30
    expect(run(b, 'tick', 31 * MIN).state.phase).toBe('idle');
    const auto = { ...P, autoWork: true };
    const r = run(b, 'tick', 31 * MIN, auto);
    expect(r.state).toMatchObject({ phase: 'work', endsAt: at(55 * MIN).toISOString() });
    expect(r.events.map((e) => e.type)).toEqual(['break-ended']);
  });

  it('a slightly late tick chains from the previous end, not from the tick', () => {
    const auto = { ...P, autoWork: true };
    const w = run(IDLE, 'start', 0).state;
    const r = run(w, 'tick', 26 * MIN, auto);
    expect(r.state).toMatchObject({ phase: 'break', endsAt: at(30 * MIN).toISOString() });
  });

  it('after an outage the missed phase is logged once, then the timer goes idle without chaining', () => {
    const auto = { ...P, autoWork: true };
    const w = step(IDLE, { type: 'start', label: 'X' }, at(0), auto).state;
    const r = run(w, 'tick', 6 * 60 * MIN, auto);
    expect(r.events).toEqual([{ type: 'work-ended', atMs: T0 + 25 * MIN, minutes: 25, label: 'X' }]);
    expect(r.state).toMatchObject({ phase: 'idle', endsAt: null, round: 1, completedToday: 1 });
    const b = run(run(w, 'tick', 26 * MIN, auto).state, 'tick', 6 * 60 * MIN, auto); // a missed break
    expect(b.events.map((e) => e.type)).toEqual(['break-ended']);
    expect(b.state.phase).toBe('idle');
  });

  it('skip is not a round: work skips to a short break, break to work, no events', () => {
    const w = run({ ...IDLE, round: 4 }, 'start', 0).state;
    const b = run(w, 'skip', MIN);
    expect(b.events).toEqual([]);
    expect(b.state).toMatchObject({ phase: 'break', long: false, round: 4, completedToday: 0 });
    expect(run(b.state, 'skip', 2 * MIN).state).toMatchObject({ phase: 'work', totalSec: 1500 });
    expect(run(IDLE, 'skip', 0).state).toBe(IDLE);
  });

  it('reset goes idle, keeps the counts and clears the label', () => {
    const w = step({ ...IDLE, round: 2, completedToday: 2 }, { type: 'start', label: 'X' }, at(0), P).state;
    expect(run(w, 'reset', MIN).state).toMatchObject({ phase: 'idle', endsAt: null, round: 2, completedToday: 2, totalSec: 0, label: null });
  });
});
