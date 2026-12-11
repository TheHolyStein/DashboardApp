import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Per-instance settings. The `.meta()` labels drive the generated settings form. */
export const settings = z.object({
  workMin: z.number().int().min(1).max(180).default(25).meta({ label: 'Focus minutes' }),
  breakMin: z.number().int().min(1).max(60).default(5).meta({ label: 'Break minutes' }),
  longBreakMin: z.number().int().min(1).max(120).default(15).meta({ label: 'Long break minutes' }),
  longEvery: z.number().int().min(2).max(12).default(4).meta({ label: 'Long break after this many rounds' }),
  autoStartNext: z.boolean().default(false).meta({ label: 'Start the next phase automatically' }),
});
export type Settings = z.infer<typeof settings>;

export type Phase = 'idle' | 'work' | 'break';

/** Minutes of the break after `round` completed work rounds: long when `round` is a positive multiple of `longEvery`. */
export function breakMinutes(round: number, s: Settings): number {
  return round > 0 && round % s.longEvery === 0 ? s.longBreakMin : s.breakMin;
}

/**
 * What the server pushes to each placed instance of the owner. `rev` is the owner's revision (rises with every
 * change to their timer); `epoch` names the server boot. Clients keep the newest data by the rule in `client/timer.ts` (`accept`).
 * The client counts down locally from `endsAt`; `pausedRemainingSec` is set only while paused.
 */
export type Snapshot = {
  epoch: string;
  rev: number;
  phase: Phase;
  endsAt: string | null;
  pausedRemainingSec: number | null;
  completedToday: number;
  round: number;
};

/** The body of `POST /action` is the new snapshot. `GET /stats` answers with focus minutes per local day, oldest first. */
export type StatsDay = { date: string; minutes: number };
export type Stats = { epoch: string; rev: number; days: StatsDay[] };

export default defineManifest({
  id: 'focus',
  name: 'Focus',
  description: 'A focus timer with work and break phases, kept on the server so every device shows the same state.',
  version: '0.1.0',
  icon: 'timer',
  scope: 'user',
  multiInstance: false,
  tile: { default: { w: 2, h: 2 }, min: { w: 2, h: 1 }, max: { w: 4, h: 4 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'tick', intervalSec: 5, mode: 'always', per: 'module' }],
  publishes: ['focus.phase', 'timer.finished'],
  subscribes: [],
  outbound: [],
});
