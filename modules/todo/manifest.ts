import { z } from 'zod';
import { TodoList } from '@dash/contract';
import { defineManifest } from '@dash/module-kit';

export const LISTS = TodoList.options;
export type TodoListId = z.infer<typeof TodoList>;
export type Bucket = 'overdue' | 'today' | 'week' | 'month' | 'later' | 'none';
export const BUCKETS: readonly Bucket[] = ['overdue', 'today', 'week', 'month', 'later', 'none'];
export type RepeatUnit = 'day' | 'week' | 'month';

/** Per-instance settings. The `.meta()` blocks drive the generated settings form. */
export const settings = z.object({
  lists: z.array(TodoList).default(LISTS.filter((l) => l !== 'shopping')).meta({ label: 'Lists', help: 'Which lists this tile shows' }),
  show: z.enum(['mine', 'all']).default('mine').meta({ label: 'Show', help: 'Mine = not assigned to someone else' }),
  hideDone: z.boolean().default(true).meta({ label: 'Hide done items' }),
});
export type Settings = z.infer<typeof settings>;

/**
 * An item as the API sends it: no source key, no tombstone marker, no internal bookkeeping. `fromCalendar` is the one
 * thing the client needs from the source key (the chip). `bucket` is computed in the caller's time zone.
 */
export interface WireItem {
  id: string;
  list: TodoListId;
  title: string;
  icon: string | null;
  note: string | null;
  qty: string | null;
  due: string | null;
  ownerId: string;
  assigneeId: string | null;
  visibility: 'private' | 'shared';
  done: boolean;
  doneAt: string | null;
  doneBy: string | null;
  version: number;
  url: string | null;
  /** The parent item of a sub-item (one level only), else null. */
  parentId: string | null;
  /** Parents only: sub-items done / total. Null for items without sub-items. */
  progress: { done: number; total: number } | null;
  /** Made by a calendar request (source key `calendar:<uid>`). */
  fromCalendar: boolean;
  repeatEvery: number | null;
  repeatUnit: RepeatUnit | null;
  rotation: string[];
  rotationIdx: number;
  createdAt: string;
  updatedAt: string;
  bucket: Bucket;
}

/**
 * The body of every items response: the caller's visible items at `{ epoch, rev }`. `rev` is one counter for the
 * whole module (the data is shared between users), raised in the same synchronous step in which a change becomes
 * visible. `order` is the caller's own per-list order (ids), `userId` the caller.
 */
export type ItemList = {
  epoch: string;
  rev: number;
  userId: string;
  items: WireItem[];
  order: Partial<Record<TodoListId, string[]>>;
};

export type SnapshotItem = {
  id: string;
  title: string;
  icon: string | null;
  list: TodoListId;
  due: string | null;
  assigneeName: string | null;
  done: boolean;
  version: number;
};

/** What the server pushes to each placed instance, built from the instance owner's point of view. */
export type Snapshot = {
  epoch: string;
  rev: number;
  /** The zone `counts` were computed in (the instance owner's); the tile groups items in the same zone. */
  timeZone: string;
  counts: Record<Bucket, number>;
  items: SnapshotItem[];
  canEdit: boolean;
};

export default defineManifest({
  id: 'todo',
  name: 'Todo',
  description: 'Day, week, month and deadline tasks with sub-items, and repeating chores shared by the household.',
  version: '0.1.0',
  icon: 'todo',
  scope: 'shared',
  multiInstance: true,
  tile: { default: { w: 3, h: 4 }, min: { w: 2, h: 2 }, max: { w: 6, h: 8 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [
    { name: 'rollover', intervalSec: 900, mode: 'always', per: 'module' },
    { name: 'handover', intervalSec: 3600, mode: 'always', per: 'module' },
  ],
  provides: ['dated.items'],
  publishes: ['todo.changed', 'todo.day.summary', 'basket.add.request', 'basket.remove.request', 'query.changed'],
  subscribes: ['todo.create.request', 'todo.remove.request', 'item.readLater'],
  outbound: [],
});
