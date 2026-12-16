import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const PATTERNS = ['box', 'relax', 'calm', 'custom'] as const;
export type PatternId = (typeof PATTERNS)[number];

/** Per-instance settings; the owner's first placed instance supplies the reminder and the defaults. */
export const settings = z.object({
  pattern: z.enum(PATTERNS).default('box').meta({ label: 'Pattern' }),
  minutes: z.number().int().min(1).max(10).default(3).meta({ label: 'Session minutes' }),
  customInhale: z.number().int().min(1).max(12).default(4).meta({ label: 'Custom: breathe in (seconds)' }),
  customHold: z.number().int().min(0).max(12).default(2).meta({ label: 'Custom: hold after in (seconds)' }),
  customExhale: z.number().int().min(1).max(12).default(6).meta({ label: 'Custom: breathe out (seconds)' }),
  customRest: z.number().int().min(0).max(12).default(0).meta({ label: 'Custom: hold after out (seconds)' }),
  reminder: z.boolean().default(false).meta({ label: 'Remind me to take a break' }),
  reminderEveryMin: z.number().int().min(15).max(240).default(60).meta({ label: 'Reminder every (minutes)' }),
  reminderStartHour: z.number().int().min(0).max(23).default(9).meta({ label: 'Reminder from hour' }),
  reminderEndHour: z
    .number()
    .int()
    .min(1)
    .max(24)
    .default(17)
    .meta({ label: 'Reminder until hour', help: 'Must be later than the start hour.' }),
  reminderWeekdaysOnly: z.boolean().default(true).meta({ label: 'Reminders on weekdays only' }),
}).refine((s) => s.reminderEndHour > s.reminderStartHour, {
  path: ['reminderEndHour'],
  message: 'The end hour must be later than the start hour',
});
export type Settings = z.infer<typeof settings>;

/**
 * What the server pushes to each placed instance of the owner. Viewers of a shared page receive it, so it holds nothing
 * private: `suggest` is household-wide, `version` is an opaque counter that changes when the owner logs a session
 * (clients re-read the caller-scoped `GET /stats`), `day` is the owner's local day.
 */
export type Snapshot = {
  /** True for a few minutes after a focus break started. */
  suggest: boolean;
  version: number;
  day: string;
};

/** The caller's own numbers (`GET /stats`, `POST /sessions`). */
export type Stats = { streak: number; minutesWeek: number; sessionsToday: number };

export type HistoryEntry = { id: string; at: string; seconds: number; pattern: PatternId };
export type History = { stats: Stats; sessions: HistoryEntry[] };

export default defineManifest({
  id: 'breathe',
  name: 'Breathe',
  description: 'Guided breathing sessions with a streak, a weekly minutes total and an optional break reminder.',
  version: '0.1.0',
  icon: 'note',
  scope: 'user',
  multiInstance: false,
  tile: { default: { w: 2, h: 2 }, min: { w: 2, h: 1 }, max: { w: 4, h: 4 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'tick', intervalSec: 30, mode: 'always', per: 'module' }],
  publishes: [],
  subscribes: ['focus.phase'],
  outbound: [],
});
