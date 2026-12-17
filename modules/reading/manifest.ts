import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Per-instance settings: the yearly goal (0 = no goal). Books belong to the user, not to a placed tile. */
export const settings = z.object({
  goal: z.number().int().min(0).max(1000).default(12).meta({ label: 'Books to finish this year (0 = no goal)' }),
});
export type Settings = z.infer<typeof settings>;

export const STATUSES = ['want', 'reading', 'finished', 'abandoned'] as const;
export type Status = (typeof STATUSES)[number];

/** One book as the server answers it. Dates are `YYYY-MM-DD` in the owner's zone. */
export type BookView = {
  id: string;
  title: string;
  author: string;
  totalPages: number;
  currentPage: number;
  status: Status;
  rating: number | null;
  startedOn: string | null;
  finishedOn: string | null;
};

/** A book currently being read, as the tile needs it. */
export type SnapshotBook = Pick<BookView, 'id' | 'title' | 'author' | 'totalPages' | 'currentPage'>;

/** What the server pushes to each placed instance, from the instance owner's point of view. */
export type Snapshot = {
  /** The owner's local date. */
  date: string;
  year: number;
  goal: number;
  finishedThisYear: number;
  pagesToday: number;
  /** Books with status `reading`, most recently touched first, at most 5. */
  reading: SnapshotBook[];
};

/** The body of `GET /overview` and of every write: the caller's whole reading state. */
export type Overview = Omit<Snapshot, 'reading'> & {
  pagesThisYear: number;
  books: BookView[];
  /** The last 30 days, oldest first, ending today. */
  days: { date: string; pages: number }[];
};

/** What `GET /lookup` suggests; nothing is saved. */
export type Lookup = { isbn: string; title: string; author: string; pages: number | null };

export default defineManifest({
  id: 'reading',
  name: 'Reading',
  description: 'Your books with reading progress, a yearly book goal and pages read per day; optional ISBN lookup.',
  version: '0.1.0',
  icon: 'note',
  scope: 'user',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'midnight', intervalSec: 600, mode: 'always', per: 'module' }],
  publishes: [],
  subscribes: [],
  outbound: [{ kind: 'host', host: 'openlibrary.org' }],
});
