import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Per-instance settings: none. Hydration data and preferences belong to the user, stored server-side. */
export const settings = z.object({});
export type Settings = z.infer<typeof settings>;

/** Reminder preferences; `wakeHour` and `sleepHour` are whole hours in the user's zone (0..24), wake before sleep. */
export type Reminders = { enabled: boolean; wakeHour: number; sleepHour: number; everyMin: number };
/** The user's hydration preferences. */
export type Prefs = { goalMl: number; sizes: number[]; reminders: Reminders };
/** Water drunk on one local calendar day. */
export type DayTotal = { date: string; ml: number };
/** One logged drink of today. `at` is UTC ISO-8601. */
export type EntryView = { id: string; at: string; ml: number };

/**
 * What the server pushes to each placed instance. Instance snapshots reach every viewer of a shared page, so it holds
 * no amounts: only the revision stamp and the owner's local date. The owner's client reads the real data from the
 * caller-scoped `GET /overview` whenever `epoch`, `rev` or `date` change. `epoch` names the server boot and `rev`
 * the module's revision (raised on every write).
 */
export type Snapshot = { epoch: string; rev: number; date: string };

/** The caller-scoped state every `/overview`-shaped response carries. Private: never pushed. */
export type Overview = Snapshot & {
  goalMl: number;
  totalMl: number;
  sizes: number[];
  /** Consecutive days meeting the goal, ending today (or yesterday while today is still open). */
  streak: number;
  /** Whether today has an entry that can be undone. */
  canUndo: boolean;
  /** The last seven days, oldest first, ending today. */
  days: DayTotal[];
  prefs: Prefs;
  /** The last 30 days, oldest first, ending today. */
  history: DayTotal[];
  /** Today's entries, oldest first. */
  entries: EntryView[];
};

export const DEFAULT_PREFS: Prefs = {
  goalMl: 2000,
  sizes: [150, 250, 500],
  reminders: { enabled: false, wakeHour: 8, sleepHour: 22, everyMin: 90 },
};

export default defineManifest({
  id: 'water',
  name: 'Water',
  description: 'Personal hydration tracker: daily goal ring, quick-add glasses, 7-day chart, streak and optional reminders.',
  version: '0.1.0',
  icon: 'habit',
  scope: 'user',
  multiInstance: false,
  tile: { default: { w: 3, h: 3 }, min: { w: 2, h: 2 }, max: { w: 6, h: 6 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'tick', intervalSec: 300, mode: 'always', per: 'module' }],
  publishes: [],
  subscribes: [],
  outbound: [],
});
