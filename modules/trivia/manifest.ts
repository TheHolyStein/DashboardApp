import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const DIFFICULTIES = ['any', 'easy', 'medium', 'hard'] as const;
export type Difficulty = 'easy' | 'medium' | 'hard';

/** Household config (admin). `category` is an Open Trivia DB category id (0 = any), `timeZone` an IANA zone. */
export const config = z.object({
  timeZone: z.string().trim().max(64).default('').meta({ label: 'Household time zone (IANA, e.g. Europe/Berlin; empty = first admin\'s zone)' }),
  category: z.number().int().min(0).max(99).default(0).meta({ label: 'Category id (0 = any, e.g. 9 = general knowledge)' }),
  difficulty: z.enum(DIFFICULTIES).default('any').meta({ label: 'Difficulty' }),
});
export type Config = z.infer<typeof config>;

export interface ScoreRow {
  name: string;
  /** Correct answers in the last 30 days (today included). */
  correct30: number;
  /** Consecutive days with a correct answer, ending today (or yesterday while today is open). */
  streak: number;
}

/** Shared snapshot: never contains the correct answer or anyone's choice. */
export interface Snapshot {
  date: string;
  /** Identifies this exact question; sent back with an answer. */
  qid: string;
  question: string;
  category: string;
  difficulty: Difficulty;
  source: 'opentdb' | 'bundled';
  choices: string[];
  /** Names of users who already answered today. */
  answeredToday: string[];
  scoreboard: ScoreRow[];
}

/** The caller's own state for today (GET /mine, POST /answer). The correct answer appears only after answering. */
export interface Mine {
  date: string;
  qid: string;
  answered: boolean;
  choice: number | null;
  correct: boolean | null;
  correctAnswer: string | null;
  streak: number;
}

export interface HistoryItem {
  date: string;
  question: string;
  category: string;
  difficulty: Difficulty;
  source: 'opentdb' | 'bundled';
  choices: string[];
  correctAnswer: string;
  myChoice: number | null;
}

export default defineManifest({
  id: 'trivia',
  name: 'Trivia',
  description: 'A question of the day for the household, with a scoreboard and streaks.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 4, h: 3 }, min: { w: 2, h: 1 }, max: { w: 6, h: 5 }, staleAfterSec: 3600 },
  settings: z.object({}),
  config,
  levels: ['view', 'edit'],
  jobs: [{ name: 'daily', intervalSec: 300, mode: 'always', per: 'module', timeoutSec: 30 }],
  publishes: [],
  subscribes: [],
  outbound: [{ kind: 'host', host: 'opentdb.com' }],
});
