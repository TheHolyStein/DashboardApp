import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const QUADRANTS = ['do', 'schedule', 'delegate', 'drop'] as const;
export type Quadrant = (typeof QUADRANTS)[number];

/** `shared` is the household matrix; `private` is the instance owner's own matrix (never shown to anybody else). */
export const settings = z.object({
  visibility: z
    .enum(['private', 'shared'])
    .default('shared')
    .meta({ label: 'Visibility', help: 'Shared: the household sees and edits one matrix. Private: only you see your own.' }),
});
export type Settings = z.infer<typeof settings>;

/** An item as the detail routes send it. */
export interface WireItem {
  id: string;
  quadrant: Quadrant;
  title: string;
  note: string;
  done: boolean;
  doneAt: string | null;
  createdAt: string;
}

/** Every matrix response: the board's items at `{ epoch, rev }`, oldest first. */
export interface ItemList {
  epoch: string;
  rev: number;
  visibility: 'shared' | 'private';
  items: WireItem[];
}

export interface QuadrantSummary {
  /** Open items. */
  count: number;
  /** Title of the oldest open item, or null. */
  top: string | null;
}

/** Pushed to each placed instance (visible to everyone who sees the page). A private matrix pushes `hidden` and no data. */
export interface Snapshot {
  epoch: string;
  rev: number;
  visibility: 'shared' | 'private';
  hidden: boolean;
  quadrants: Record<Quadrant, QuadrantSummary>;
}

export default defineManifest({
  id: 'matrix',
  name: 'Matrix',
  description: 'Eisenhower matrix: sort tasks into do, schedule, delegate and drop, shared or private.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: true,
  tile: { default: { w: 3, h: 3 }, min: { w: 2, h: 2 }, max: { w: 6, h: 6 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [],
  publishes: ['todo.create.request'],
  subscribes: [],
  outbound: [],
});
