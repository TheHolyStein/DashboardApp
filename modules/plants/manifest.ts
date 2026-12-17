import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Admin config: the household time zone used for "today" and the daily reminder. Empty = the first admin user's zone, else UTC. */
export const config = z.object({
  timeZone: z.string().trim().max(64).default('').meta({ label: 'Household time zone (IANA, e.g. Europe/Berlin; empty = first admin\'s zone)' }),
});
export type Config = z.infer<typeof config>;

/** One plant as every viewer sees it. `waterDays`/`fertDays`: days until due (negative = overdue), `fertDays` null when never. */
export interface WirePlant {
  id: string;
  name: string;
  location: string;
  waterEvery: number;
  fertEvery: number;
  notes: string;
  waterDays: number;
  fertDays: number | null;
  lastWatered: string | null;
  lastWateredBy: string | null;
  lastFertilized: string | null;
  lastFertilizedBy: string | null;
}

/** Pushed to everyone (shared module, one shared snapshot). Sorted: most overdue water first. */
export interface Snapshot {
  today: string;
  plants: WirePlant[];
}

export interface HistoryEntry {
  id: string;
  kind: 'water' | 'fertilize';
  at: string;
  by: string | null;
}

export default defineManifest({
  id: 'plants',
  name: 'Plants',
  description: 'Shared plant care: watering and fertilizing schedules, who did it last, daily reminder.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config,
  levels: ['view', 'edit'],
  jobs: [{ name: 'refresh', intervalSec: 900, mode: 'always', per: 'module', timeoutSec: 30 }],
  publishes: ['query.changed'],
  subscribes: [],
  outbound: [],
  provides: ['dated.items'],
});
