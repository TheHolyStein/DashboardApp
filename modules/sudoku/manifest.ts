import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

/** One user's state for one difficulty today, as the tile shows it. */
export type Status = {
  state: 'new' | 'started' | 'solved';
  /** Cells the player filled in (not counting the givens). */
  filled: number;
  /** Cells that were empty at the start. */
  blanks: number;
  elapsedSec: number;
  solvedSec: number | null;
};

/** One leaderboard line: a household member's solve time today. No grid, no progress. */
export type BoardEntry = { name: string; seconds: number; mine: boolean };

/**
 * What the server pushes to each placed instance: the owner's status per difficulty and the household leaderboard
 * (top five per difficulty). `date` is the UTC puzzle day shared by the household.
 */
export type Snapshot = {
  date: string;
  mine: Record<Difficulty, Status>;
  board: Record<Difficulty, BoardEntry[]>;
};

/** `GET/PUT /game`: the caller's game. `givens` and `values` are 81 digits, 0 = empty; the solution is never included. */
export type Game = {
  date: string;
  difficulty: Difficulty;
  givens: string;
  values: string;
  /** Pencil marks: bit d-1 set = digit d noted. 81 numbers 0-511. */
  pencil: number[];
  elapsedSec: number;
  solved: boolean;
  solvedSec: number | null;
};

export default defineManifest({
  id: 'sudoku',
  name: 'Sudoku',
  description: 'A daily sudoku in three difficulties, the same for the whole household, with today’s solve-time leaderboard.',
  version: '0.1.0',
  icon: 'note',
  scope: 'user',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  // The puzzle day is the UTC date: once a minute-ish the snapshots are rebuilt so the tile turns over at 00:00 UTC.
  jobs: [{ name: 'rollover', intervalSec: 300, mode: 'always', per: 'module', timeoutSec: 30 }],
  publishes: [],
  subscribes: [],
  outbound: [],
});
