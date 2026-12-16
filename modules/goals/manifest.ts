import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Per-instance settings: none. Goals belong to the user, not to a placed tile. */
export const settings = z.object({});
export type Settings = z.infer<typeof settings>;

/** A goal as the tile needs it. Amounts are in the goal's own unit; `percent` is not capped (120 = overshoot). */
export type SnapshotGoal = {
  id: string;
  title: string;
  unit: string;
  target: number;
  progress: number;
  percent: number;
  /** Linear pace: what should be done by today. */
  expected: number;
  /** progress - expected: positive = ahead, negative = behind. */
  delta: number;
  done: boolean;
  deadline: string;
  /** False for another user's shared goal (read-only). */
  mine: boolean;
  /** Name of the owner, only for goals that are not mine. */
  ownerName?: string;
};

/**
 * What the server pushes to each placed instance. A shared page delivers it to every viewer, so it holds ONLY the
 * owner's goals marked shared, plus `rev` (changes on every write; the owner's client then refetches `GET /goals`).
 */
export type Snapshot = { date: string; rev: string; goals: SnapshotGoal[] };

export type Milestone = { id: string; label: string; at: number; reached: boolean };

export type GoalView = SnapshotGoal & {
  start: string;
  shared: boolean;
  milestones: Milestone[];
  entryCount: number;
};

/** Body of every `/goals` answer: goals visible to the caller, with the caller's local `date`. */
export type GoalList = { date: string; goals: GoalView[] };

export type Entry = { id: string; amount: number; note: string; date: string };

export default defineManifest({
  id: 'goals',
  name: 'Goals',
  description: 'Personal goals with a numeric target and deadline, progress entries, milestones and an ahead/behind pace check.',
  version: '0.1.0',
  icon: 'note',
  scope: 'user',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 6 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'midnight', intervalSec: 600, mode: 'always', per: 'module' }],
  publishes: [],
  subscribes: [],
  outbound: [],
});
