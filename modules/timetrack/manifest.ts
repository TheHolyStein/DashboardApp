import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Project colours are theme tokens (`--db-<key>`), so every theme restyles them. */
export const COLORS = ['accent', 'accent-2', 'ok', 'warn', 'crit', 'muted'] as const;
export type Color = (typeof COLORS)[number];

export interface Project {
  id: string;
  name: string;
  color: Color;
  archived: boolean;
}

export interface Running {
  entryId: string;
  projectId: string;
  /** ISO UTC. The client counts up from here. */
  startedAt: string;
}

/**
 * What the server pushes to the owner's instances. `epoch` names the server boot and `rev` rises with every change
 * of the owner's data; clients keep the newest by `accept` (client/format.ts). `todayDoneMs` counts finished
 * entries since `dayStart` (the start of the owner's local day, ISO UTC); the running entry is added by the client.
 */
export interface Snapshot {
  epoch: string;
  rev: number;
  dayStart: string;
  todayDoneMs: number;
  running: Running | null;
  /** Project of the newest entry (if still active): the tile's one-tap start. */
  lastProjectId: string | null;
  /** Active (not archived) projects only. */
  projects: Project[];
}

export interface Entry {
  id: string;
  projectId: string;
  /** ISO UTC. */
  start: string;
  /** ISO UTC; null while running. */
  end: string | null;
  /** `YYYY-MM-DDTHH:mm` in the owner's zone (for datetime-local inputs). */
  startLocal: string;
  endLocal: string | null;
  note: string;
}

export interface DayTotals {
  date: string;
  ms: Record<string, number>;
}

/** `GET /overview`: everything the detail view shows. Totals include the running entry up to `asOf`. */
export interface Overview {
  asOf: string;
  projects: Project[];
  entries: Entry[];
  today: Record<string, number>;
  week: Record<string, number>;
  days: DayTotals[];
  todayTotal: number;
  weekTotal: number;
}

export default defineManifest({
  id: 'timetrack',
  name: 'Timetrack',
  description: 'Track time per project with a running timer and manual entries, with daily and weekly totals and a CSV export.',
  version: '0.1.0',
  icon: 'timer',
  scope: 'user',
  multiInstance: false,
  tile: { default: { w: 2, h: 2 }, min: { w: 2, h: 1 }, max: { w: 4, h: 4 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  // Pushes a fresh snapshot when the local day rolls over and after a restart.
  jobs: [{ name: 'rollover', intervalSec: 60, mode: 'always', per: 'module' }],
  publishes: [],
  subscribes: [],
  outbound: [],
});
