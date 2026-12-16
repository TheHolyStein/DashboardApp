import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** The editable fields of a preset (the body of `POST /presets`; `PATCH` takes any subset). */
export const presetFields = z.object({
  name: z.string().trim().min(1).max(40),
  workMin: z.number().int().min(1).max(180),
  shortMin: z.number().int().min(1).max(60),
  longMin: z.number().int().min(1).max(120),
  longEvery: z.number().int().min(2).max(12),
  autoBreak: z.boolean(),
  autoWork: z.boolean(),
  goal: z.number().int().min(1).max(30),
});
export type PresetFields = z.infer<typeof presetFields>;
export type Preset = PresetFields & { id: string };

export const soundKinds = ['none', 'bell', 'soft', 'digital'] as const;
export const soundPrefs = z.object({
  kind: z.enum(soundKinds),
  volume: z.number().int().min(0).max(100),
  tick: z.boolean(),
});
export type SoundPrefs = z.infer<typeof soundPrefs>;

/** `break` covers short and long breaks (the snapshot's `long` tells them apart); it matches the `focus.phase` event. */
export type Phase = 'idle' | 'work' | 'break';

/**
 * What the server pushes to each placed instance of the owner and answers `POST /action` with.
 * `rev` rises with every change to the owner's timer, presets or sound; `epoch` names the server boot (see `accept`).
 * Private details (task label, preset name, sound) are not in it: see `Mine`.
 * `totalSec` is the length of the current phase (idle: the next focus length). A break that waits to be started
 * (auto-start breaks off) is `endsAt: null` with `pausedRemainingSec === totalSec`.
 */
export type Snapshot = {
  epoch: string;
  rev: number;
  phase: Phase;
  long: boolean;
  endsAt: string | null;
  pausedRemainingSec: number | null;
  totalSec: number;
  completedToday: number;
  round: number;
  /** The active preset's daily goal. The name, label and sound live in `Mine` (snapshots reach every viewer of a shared page). */
  goal: number;
};

/** `GET /mine`: the caller's private timer details. Never part of a pushed snapshot. */
export type Mine = { epoch: string; rev: number; label: string | null; preset: Preset; sound: SoundPrefs };

/** `GET /presets` and the answer of every preset route. */
export type PresetList = { epoch: string; rev: number; activeId: string; presets: Preset[]; labels: string[] };

export type StatsDay = { date: string; minutes: number; rounds: number };
export type LabelMinutes = { label: string; minutes: number };
/** `GET /stats`: minutes per local day (oldest first), minutes per label over the last 7 days, goal streak. */
export type Stats = {
  epoch: string;
  rev: number;
  days: StatsDay[];
  labels: LabelMinutes[];
  streak: number;
  today: { rounds: number; goal: number };
};

export const settings = z.object({});
export type Settings = z.infer<typeof settings>;

export default defineManifest({
  id: 'pomodoro',
  name: 'Pomodoro',
  description: 'A customizable Pomodoro timer with presets, task labels, sounds and stats, kept on the server so every device agrees.',
  version: '0.1.0',
  icon: 'timer',
  scope: 'user',
  multiInstance: false,
  tile: { default: { w: 2, h: 2 }, min: { w: 2, h: 1 }, max: { w: 4, h: 4 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'tick', intervalSec: 5, mode: 'always', per: 'module' }],
  publishes: ['focus.phase', 'timer.finished'],
  subscribes: [],
  outbound: [],
});
