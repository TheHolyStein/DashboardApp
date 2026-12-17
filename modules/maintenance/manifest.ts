import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export type Unit = 'day' | 'week' | 'month' | 'year';

/** One task as the list route sends it. `days` = days until next due from the caller's today (negative = overdue). */
export interface WireTask {
  id: string;
  title: string;
  area: string;
  every: number;
  unit: Unit;
  lastDone: string;
  nextDue: string;
  remindDays: number | null;
  notes: string;
  days: number;
}
export interface TaskList {
  today: string;
  tasks: WireTask[];
}
export interface WireHistory {
  id: string;
  doneOn: string;
  doneBy: string | null;
  note: string;
  costCents: number | null;
}
export interface YearCost {
  year: number;
  cents: number;
  count: number;
}
export interface HistoryList {
  entries: WireHistory[];
  years: YearCost[];
}
/** Pushed tile snapshot: every task is shared, so one shape for all viewers. Sorted by next due. */
export interface Snapshot {
  total: number;
  tasks: Array<{ id: string; title: string; area: string; nextDue: string }>;
}

export default defineManifest({
  id: 'maintenance',
  name: 'Maintenance',
  description: 'Recurring home and car maintenance tasks with intervals, reminders, history and costs.',
  version: '0.1.0',
  icon: 'settings',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'remind', intervalSec: 3600, mode: 'always', per: 'module', timeoutSec: 30 }],
  publishes: ['query.changed'],
  subscribes: [],
  outbound: [],
  provides: ['dated.items'],
});
