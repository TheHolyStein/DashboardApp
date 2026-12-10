import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Per-instance settings: none. Habits belong to the user, not to a placed tile. */
export const settings = z.object({});
export type Settings = z.infer<typeof settings>;

/** One habit as the snapshot carries it: what the tile needs, nothing more. */
export type SnapshotHabit = {
  id: string;
  title: string;
  icon: string;
  doneToday: boolean;
  scheduledToday: boolean;
  current: number;
};

/**
 * What the server pushes to each placed instance, built from the instance owner's point of view. `date` is the owner's
 * local date. `epoch` names the server boot and `rev` the module's revision: a client applies data from a new epoch
 * always and, within one epoch, only data at least as new as the newest it has seen.
 */
export type Snapshot = {
  epoch: string;
  rev: number;
  date: string;
  habits: SnapshotHabit[];
};

/** One day of the 12-week heatmap. */
export type HeatDay = { date: string; scheduled: boolean; done: boolean };

/** A habit as `GET /habits` answers it (the caller's own habits, archived ones included). */
export type HabitView = SnapshotHabit & {
  daysMask: number;
  archived: boolean;
  best: number;
  /** The last 84 days, oldest first, ending today. */
  heatmap: HeatDay[];
};

/** The body of every `/habits` response: the caller's habits at `{ epoch, rev }`, with the caller's local `date`. */
export type HabitList = {
  epoch: string;
  rev: number;
  date: string;
  habits: HabitView[];
};

export default defineManifest({
  id: 'habits',
  name: 'Habits',
  description: 'Today’s habit checkboxes with streaks and a 12-week history, counted in your time zone.',
  version: '0.1.0',
  icon: 'habit',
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
