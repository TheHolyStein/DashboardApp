import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export type Rule = 'high' | 'low';
export type GameStatus = 'active' | 'finished' | 'abandoned';

export const MAX_PLAYERS = 12;
export const MIN_PLAYERS = 2;
export const MAX_SCORE = 1_000_000;

const settingsSchema = z.object({});

export interface WirePlayer {
  /** `u:<user id>` for a household member, `g:<lowercased name>` for a guest. Stable inside one game. */
  key: string;
  name: string;
  userId: string | null;
}

export interface WireRound {
  id: string;
  n: number;
  scores: Record<string, number>;
}

export interface WireGame {
  id: string;
  name: string;
  rule: Rule;
  status: GameStatus;
  players: WirePlayer[];
  rounds: WireRound[];
  totals: Record<string, number>;
  /** Player keys currently best (empty before the first round). */
  leaders: string[];
  /** Player keys that won (finished games only). */
  winners: string[];
  createdAt: string;
  finishedAt: string | null;
}

export interface WireTally {
  id: string;
  name: string;
  count: number;
}

export interface PlayerStat {
  key: string;
  name: string;
  played: number;
  wins: number;
}

export interface GameStat {
  /** Display name (the newest spelling). */
  name: string;
  played: number;
  players: PlayerStat[];
}

export interface Stats {
  overall: PlayerStat[];
  perGame: GameStat[];
}

export interface HouseholdUser {
  id: string;
  name: string;
}

/** GET /state and every mutation answer. */
export interface State {
  active: WireGame | null;
  history: WireGame[];
  stats: Stats;
  tallies: WireTally[];
  recentNames: string[];
  users: HouseholdUser[];
}

export interface TilePlayer {
  key: string;
  name: string;
  userId: string | null;
  total: number;
  leader: boolean;
}

/** Module-wide snapshot: shared household data only (game names, player names, scores, tallies). */
export interface Snapshot {
  active: { id: string; name: string; rule: Rule; rounds: number; players: TilePlayer[] } | null;
  last: { name: string; winners: string[]; finishedAt: string } | null;
  tallies: WireTally[];
}

export type Settings = z.infer<typeof settingsSchema>;

export default defineManifest({
  id: 'scoreboard',
  name: 'Scoreboard',
  description: 'Game-night scores for the household: rounds, running totals, winners, all-time wins and quick tally counters.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: settingsSchema,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [],
  publishes: [],
  subscribes: [],
  outbound: [],
});
