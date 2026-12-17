import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

const settingsSchema = z.object({
  quickList: z.string().trim().max(60).default('').meta({ label: 'Tile button list (name; empty = first list)' }),
});

export type ResultKind = 'dice' | 'coin' | 'pick' | 'rotation';

/** One outcome. Dice: `label` is the notation, `rolls`/`total`. Coin: `coin`. Pick/rotation: `label` is the list name, `text` the choice. */
export interface DecisionResult {
  id: string;
  kind: ResultKind;
  label: string;
  total: number | null;
  rolls: number[] | null;
  modifier: number | null;
  coin: 'heads' | 'tails' | null;
  text: string | null;
  /** Rotation only: members still waiting this cycle, after this turn. */
  remaining: number | null;
  /** Rotation only: members in the list. */
  size: number | null;
  by: string;
  at: string;
}

export interface ListInfo {
  id: string;
  kind: 'pick' | 'rotation';
  name: string;
  count: number;
}

/** The module-wide shared snapshot: identical for every viewer. */
export interface Snapshot {
  results: DecisionResult[];
  lists: ListInfo[];
}

/** Full list for the editor (`GET /lists`). `used` = rotation members that already had a turn this cycle. */
export interface ListFull {
  id: string;
  kind: 'pick' | 'rotation';
  name: string;
  items: string[];
  used: string[];
}

export const HISTORY = 10;

export type Settings = z.infer<typeof settingsSchema>;

export default defineManifest({
  id: 'decider',
  name: 'Decider',
  description: 'Dice, coin flip, random picks from saved lists and fair rotations, with results shared on every screen.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 2 }, max: { w: 6, h: 4 } },
  settings: settingsSchema,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [],
  publishes: [],
  subscribes: [],
  outbound: [],
});
