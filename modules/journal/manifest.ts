import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Number of bundled prompts (the list itself lives in the client, as t() calls, so German can replace them). */
export const PROMPT_COUNT = 40;
export const TEXT_MAX = 10_000;
export const GRATITUDE_MAX_LINES = 3;
export const GRATITUDE_MAX_CHARS = 200;

/**
 * What the server pushes to a placed instance. It is deliberately NOT private: a shared page delivers an instance's
 * snapshot to every viewer, so it holds only the owner's local date and the prompt number (a function of the date).
 * Entries, moods and streaks are fetched by the owner through caller-scoped routes.
 */
export type Snapshot = { date: string; promptIndex: number };

/** One journal day as the owner wrote it. */
export type Entry = {
  date: string;
  mood: number | null;
  energy: number | null;
  gratitude: string[];
  text: string;
  updatedAt: string;
};

/** A day in a list or chart: ratings only (plus a short preview in the list). */
export type DaySummary = { date: string; mood: number | null; energy: number | null };
export type ListItem = DaySummary & { preview: string };

/** `GET /overview`: everything the tile and the top of the detail need, for the caller only. */
export type Overview = {
  date: string;
  promptIndex: number;
  today: Entry | null;
  streak: number;
  best: number;
  /** The last 7 local days ending today, oldest first (mood null = no entry or no mood). */
  week: { date: string; mood: number | null }[];
  /** The last 30 local days ending today, oldest first (null ratings = missing). */
  chart: DaySummary[];
};

export type EntryAnswer = { date: string; promptIndex: number; entry: Entry | null };
export type EntryList = { items: ListItem[]; next: string | null };

export default defineManifest({
  id: 'journal',
  name: 'Journal',
  description: 'A private daily journal: mood, energy, gratitude, free text, a prompt of the day and a writing streak.',
  version: '0.1.0',
  icon: 'note',
  scope: 'user',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'midnight', intervalSec: 600, mode: 'always', per: 'module' }],
  publishes: [],
  subscribes: [],
  outbound: [],
});
