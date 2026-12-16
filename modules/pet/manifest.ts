import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';
import type { ActionType, LogKind, Species, Stats } from './pet.js';

export type LogEntry = { id: string; at: string; kind: LogKind; who: string | null };

/**
 * Module-wide snapshot. `stats` are the values at `at`; clients apply the linear decay for the time since (see `pet.ts`),
 * so the snapshot only changes when something happens to the pet.
 */
export type Snapshot = {
  name: string;
  species: Species;
  bornAt: string;
  stats: Stats;
  at: string;
  xp: number;
  cooldowns: Record<ActionType, string | null>;
  log: LogEntry[];
};

export default defineManifest({
  id: 'pet',
  name: 'Pet',
  description: 'A shared household pet that gets hungry over time and grows when the home gets things done.',
  version: '0.1.0',
  icon: 'habit',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 3 }, min: { w: 2, h: 2 }, max: { w: 6, h: 5 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'hungry', intervalSec: 900, mode: 'always', per: 'module', timeoutSec: 30 }],
  publishes: [],
  subscribes: ['timer.finished', 'todo.changed', 'focus.phase'],
  outbound: [],
});
