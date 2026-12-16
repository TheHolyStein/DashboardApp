import { defineManifest } from '@dash/module-kit';
import { z } from 'zod';

export const MAX_OPTIONS = 10;
export const MIN_OPTIONS = 2;
export const MAX_SNAPSHOT_POLLS = 6;
export const MAX_OPEN_POLLS = 50;

/** One option of an open poll in the shared snapshot: counts only, never who voted. */
export interface SnapshotOption {
  id: string;
  label: string;
  /** Absent on an open anonymous poll: live counts would reveal who voted for what in a small household. */
  count?: number;
}

export interface SnapshotPoll {
  id: string;
  question: string;
  multiple: boolean;
  anonymous: boolean;
  allowAdd: boolean;
  closesAt: string | null;
  totalVoters: number;
  options: SnapshotOption[];
}

/** Shared (module-wide) snapshot: open polls, newest first. No per-user choice, no voter names. */
export interface Snapshot {
  rev: number;
  openTotal: number;
  polls: SnapshotPoll[];
}

export interface WireOption {
  id: string;
  label: string;
  /** Absent while an anonymous poll is open (results appear when it closes). */
  count?: number;
  /** Percent of voters (0..100, rounded); absent like `count`. */
  pct?: number;
  /** Voter names; present only on named polls, otherwise the key is absent. */
  voters?: string[];
}

/** A poll as one caller sees it (GET /polls). `mine` is the caller's own choice. */
export interface WirePoll {
  id: string;
  question: string;
  multiple: boolean;
  anonymous: boolean;
  allowAdd: boolean;
  createdBy: { id: string; name: string };
  createdAt: string;
  closesAt: string | null;
  closedAt: string | null;
  open: boolean;
  totalVoters: number;
  options: WireOption[];
  mine: string[];
  canManage: boolean;
}

export interface PollList {
  rev: number;
  polls: WirePoll[];
}

export default defineManifest({
  id: 'polls',
  name: 'Polls',
  description: 'Household polls: ask a question, let everyone vote, see results as bars.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 3 }, min: { w: 2, h: 2 }, max: { w: 6, h: 6 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'closeDue', intervalSec: 60, mode: 'always', per: 'module', timeoutSec: 30 }],
  publishes: [],
  subscribes: [],
  outbound: [],
});
