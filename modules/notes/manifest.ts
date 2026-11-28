import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const NOTE_COLORS = ['default', 'accent', 'ok', 'warn'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

/**
 * Per-instance settings. `shared` is the household board; `private` is the instance owner's own board (never shown
 * to anybody else, not even on a shared page).
 */
export const settings = z.object({
  boardId: z
    .enum(['shared', 'private'])
    .default('shared')
    .meta({ label: 'Board', help: 'Shared: everybody sees the notes. Private: only you see your own board.' }),
  max: z.number().int().min(1).max(10).default(3).meta({ label: 'Notes on the tile', help: 'Pinned notes first, then the newest.' }),
});
export type Settings = z.infer<typeof settings>;

/** A note as the detail routes send it. `version` is the optimistic-lock counter. */
export interface WireNote {
  id: string;
  text: string;
  color: NoteColor;
  pinned: boolean;
  authorId: string;
  authorName: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Every notes response: the board's notes at `{ epoch, rev }`, pinned first, then newest. */
export interface NoteList {
  epoch: string;
  rev: number;
  board: 'shared' | 'private';
  notes: WireNote[];
}

export interface SnapshotNote {
  id: string;
  /** Truncated server-side; the detail pane loads the full text. */
  text: string;
  color: NoteColor;
  pinned: boolean;
  authorName: string;
}

/** What the server pushes to each placed instance (visible to everyone who can see the page). */
export interface Snapshot {
  epoch: string;
  rev: number;
  board: 'shared' | 'private';
  /** True for a private board: its notes never go into a snapshot. */
  hidden: boolean;
  /** Notes on the board (0 when hidden). */
  total: number;
  notes: SnapshotNote[];
}

export default defineManifest({
  id: 'notes',
  name: 'Notes',
  description: 'Shared notes and a private board per person, with pinned notes and @mentions.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: true,
  tile: { default: { w: 3, h: 3 }, min: { w: 2, h: 2 }, max: { w: 8, h: 8 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [],
  publishes: [],
  subscribes: [],
  outbound: [],
});
