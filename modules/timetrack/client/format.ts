import type { Color, Project, Running, State } from '../manifest.js';

export const EMPTY_STATE: State = {
  epoch: '',
  rev: -1,
  dayStart: '1970-01-01T00:00:00.000Z',
  todayDoneMs: 0,
  running: null,
  lastProjectId: null,
  projects: [],
};

/** Keep the newest data: a new epoch (server boot) always wins; within an epoch the higher or equal rev wins. */
export function accept<T extends { epoch: string; rev: number }>(held: T, incoming: T): T {
  return incoming.epoch !== held.epoch || incoming.rev >= held.rev ? incoming : held;
}

const two = (n: number): string => String(n).padStart(2, '0');

/** `h:mm:ss` */
export function hms(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** `h:mm` (rounded down to the minute) */
export function hm(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return `${Math.floor(m / 60)}:${two(m % 60)}`;
}

/** Elapsed time of the running entry at `nowMs`. */
export function elapsedMs(running: Running | null, nowMs: number): number {
  return running ? Math.max(0, nowMs - Date.parse(running.startedAt)) : 0;
}

/** Today's total: finished entries plus the part of the running one that falls into today. */
export function todayMs(s: State, nowMs: number): number {
  if (!s.running) return s.todayDoneMs;
  const from = Math.max(Date.parse(s.running.startedAt), Date.parse(s.dayStart));
  return s.todayDoneMs + Math.max(0, nowMs - from);
}

/** The project the tile's one-tap start uses: the last one, else the first active one. */
export function quickProject(s: State): Project | undefined {
  return s.projects.find((p) => p.id === s.lastProjectId) ?? s.projects[0];
}

export const DAY_MS = 86_400_000;

/** True when the running entry is older than 24 h (it is cut at 24 h when stopped). */
export const overlong = (running: Running | null, nowMs: number): boolean => elapsedMs(running, nowMs) > DAY_MS;

export const swatch = (color: Color): string => `var(--db-${color})`;
