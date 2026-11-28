import { describe, expect, it } from 'vitest';
import { settings } from '../manifest.js';
import { IDLE, step, type State } from '../server/machine.js';

const T0 = new Date('2026-01-01T12:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60_000;
const s = settings.parse({}); // workMin 25, breakMin 5, longBreakMin 15, longEvery 4, autoStartNext false

describe('focus machine', () => {
  it('start → work with endsAt now+25 min', () => {
    const { state, events } = step(IDLE, { type: 'start' }, T0, s);
    expect(state).toMatchObject({ phase: 'work', endsAt: new Date(T0.getTime() + 25 * MIN).toISOString(), pausedRemainingSec: null });
    expect(events).toEqual([]);
  });

  it('start while running changes nothing', () => {
    const running = step(IDLE, { type: 'start' }, T0, s).state;
    expect(step(running, { type: 'start' }, at(MIN), s).state).toBe(running);
  });

  it('tick past endsAt → break and events work-ended', () => {
    const running = step(IDLE, { type: 'start' }, T0, s).state;
    const { state, events } = step(running, { type: 'tick' }, at(25 * MIN), s);
    expect(events).toEqual([{ type: 'work-ended', atMs: T0.getTime() + 25 * MIN }]);
    expect(state).toMatchObject({
      phase: 'break',
      endsAt: new Date(T0.getTime() + 30 * MIN).toISOString(), // break starts at the previous end, not at the tick
    });
  });

  it('a finished work round advances round and completedToday', () => {
    const running = step(IDLE, { type: 'start' }, T0, s).state;
    const { state } = step(running, { type: 'tick' }, at(25 * MIN), s);
    expect(state).toMatchObject({ round: 1, completedToday: 1 });
  });

  it('tick before endsAt changes nothing', () => {
    const running = step(IDLE, { type: 'start' }, T0, s).state;
    const r = step(running, { type: 'tick' }, at(24 * MIN), s);
    expect(r.state).toEqual(running);
    expect(r.events).toEqual([]);
  });

  it('4th break is long', () => {
    let state: State = IDLE;
    let now = T0.getTime();
    const breakLengths: number[] = [];
    state = step(state, { type: 'start' }, new Date(now), s).state;
    for (let round = 1; round <= 4; round++) {
      // end of work
      now = Date.parse(state.endsAt!);
      state = step(state, { type: 'tick' }, new Date(now), s).state;
      breakLengths.push((Date.parse(state.endsAt!) - now) / MIN);
      // end of break -> idle (autoStartNext is false)
      now = Date.parse(state.endsAt!);
      state = step(state, { type: 'tick' }, new Date(now), s).state;
      state = step(state, { type: 'start' }, new Date(now), s).state;
    }
    expect(breakLengths).toEqual([5, 5, 5, 15]);
  });

  it('pause/resume preserves remaining seconds', () => {
    const running = step(IDLE, { type: 'start' }, T0, s).state;
    const paused = step(running, { type: 'pause' }, at(10 * MIN), s).state;
    expect(paused).toMatchObject({ phase: 'work', endsAt: null, pausedRemainingSec: 15 * 60 });
    // time passes while paused; nothing ends
    expect(step(paused, { type: 'tick' }, at(60 * MIN), s).events).toEqual([]);
    const resumed = step(paused, { type: 'resume' }, at(60 * MIN), s).state;
    expect(resumed).toMatchObject({ endsAt: new Date(60 * MIN + T0.getTime() + 15 * MIN).toISOString(), pausedRemainingSec: null });
  });

  it('pause rounds the remaining time up to whole seconds', () => {
    const running = step(IDLE, { type: 'start' }, T0, s).state;
    const paused = step(running, { type: 'pause' }, at(MIN + 1), s).state;
    expect(paused.pausedRemainingSec).toBe(1440); // 24 min minus 1 ms, rounded up to whole seconds
  });

  it('autoStartNext false returns to idle after break', () => {
    const running = step(IDLE, { type: 'start' }, T0, s).state;
    const onBreak = step(running, { type: 'tick' }, at(25 * MIN), s).state;
    const r = step(onBreak, { type: 'tick' }, at(30 * MIN), s);
    expect(r.events.map((e) => e.type)).toEqual(['break-ended']);
    expect(r.state).toMatchObject({ phase: 'idle', endsAt: null, round: 1, completedToday: 1 });
  });

  it('autoStartNext true starts the next work phase at the break end', () => {
    const auto = settings.parse({ autoStartNext: true });
    const running = step(IDLE, { type: 'start' }, T0, auto).state;
    const onBreak = step(running, { type: 'tick' }, at(25 * MIN), auto).state;
    const r = step(onBreak, { type: 'tick' }, at(31 * MIN), auto);
    expect(r.events.map((e) => e.type)).toEqual(['break-ended']);
    expect(r.state).toMatchObject({ phase: 'work', endsAt: new Date(T0.getTime() + 55 * MIN).toISOString() });
  });

  it('a late tick catches up phase ends in order', () => {
    const auto = settings.parse({ autoStartNext: true });
    const running = step(IDLE, { type: 'start' }, T0, auto).state;
    const r = step(running, { type: 'tick' }, at(31 * MIN), auto);
    expect(r.events.map((e) => e.type)).toEqual(['work-ended', 'break-ended']);
    expect(r.state).toMatchObject({ phase: 'work', round: 1, completedToday: 1 });
  });

  it('skip moves to the next phase without counting a round or events', () => {
    const running = step(IDLE, { type: 'start' }, T0, s).state;
    const r = step(running, { type: 'skip' }, at(MIN), s);
    expect(r.events).toEqual([]);
    expect(r.state).toMatchObject({ phase: 'break', round: 0, completedToday: 0, endsAt: new Date(T0.getTime() + 6 * MIN).toISOString() });
    expect(step(r.state, { type: 'skip' }, at(2 * MIN), s).state.phase).toBe('work');
  });

  it('reset returns to idle and keeps the counters', () => {
    const running = step(IDLE, { type: 'start' }, T0, s).state;
    const done = step(running, { type: 'tick' }, at(25 * MIN), s).state;
    const r = step(done, { type: 'reset' }, at(26 * MIN), s).state;
    expect(r).toMatchObject({ phase: 'idle', endsAt: null, pausedRemainingSec: null, round: 1, completedToday: 1 });
  });

  it('pause and resume do nothing while idle', () => {
    expect(step(IDLE, { type: 'pause' }, T0, s).state).toBe(IDLE);
    expect(step(IDLE, { type: 'resume' }, T0, s).state).toBe(IDLE);
  });
});
