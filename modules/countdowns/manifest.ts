import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Per-instance settings. The `.meta()` blocks drive the generated settings form. */
export const settings = z.object({
  max: z.number().int().min(1).max(10).default(4).meta({ label: 'Show up to', help: 'How many items the tile lists' }),
  show: z
    .enum(['all', 'birthdays', 'countdowns'])
    .default('all')
    .meta({ label: 'Show', help: 'Birthdays, countdowns or both' }),
});
export type Settings = z.infer<typeof settings>;

export type ItemKind = 'countdown' | 'birthday';

/** Whether the `show` setting lists items of this kind. */
export function showsKind(show: Settings['show'], kind: string): boolean {
  switch (show) {
    case 'all':
      return true;
    case 'birthdays':
      return kind === 'birthday';
    case 'countdowns':
      return kind === 'countdown';
  }
}

/** What the tile needs: the next items of the instance owner, with days left and (birthdays) the age turned. */
export type Snapshot = {
  /** Boot id of the server and the module-wide revision (raised on every change): the client keeps the newer one. */
  epoch: string;
  rev: number;
  items: Array<{ id: string; title: string; icon: string; date: string; days: number; kind: string; turns: number | null }>;
};

/** The answer of GET /items: the caller's visible items at `{ epoch, rev }`. */
export type ItemList = { epoch: string; rev: number; items: WireItem[] };

/** An item as the items route answers it, computed for the caller. `mine` replaces the owner id, which others never see. */
export interface WireItem {
  id: string;
  kind: ItemKind;
  title: string;
  icon: string;
  /** The date as entered: a countdown's day, or a birthday's birth date. */
  date: string;
  yearly: boolean;
  yearOfBirth: number | null;
  visibility: 'private' | 'shared';
  mine: boolean;
  /** The next day this item falls on (equal to `date` unless it repeats yearly). */
  nextDate: string;
  days: number;
  /** Birthdays: the age reached on `nextDate`. */
  turns: number | null;
}

export default defineManifest({
  id: 'countdowns',
  name: 'Countdowns',
  description: 'Days until your next dates, and birthdays with the age they turn and reminders.',
  version: '0.1.0',
  icon: 'timer',
  scope: 'shared',
  multiInstance: true,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 6 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'refresh', intervalSec: 3600, mode: 'always', per: 'module' }],
  publishes: [],
  subscribes: ['countdown.request'],
  outbound: [],
});
