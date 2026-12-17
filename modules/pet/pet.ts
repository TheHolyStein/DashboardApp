// Pure pet rules shared by the server and the client. No host, no clock: callers pass times in.

export type Species = 'cat' | 'dog' | 'blob';
export type Mood = 'happy' | 'content' | 'hungry' | 'tired' | 'sad';
export type ActionType = 'feed' | 'play' | 'rest';
export type SourceKind = 'timer' | 'todo' | 'focus';
export type LogKind = ActionType | SourceKind;

/** `hunger` is fullness: 100 = full, 0 = starving. */
export interface Stats {
  hunger: number;
  happiness: number;
  energy: number;
}

export const SPECIES: readonly Species[] = ['cat', 'dog', 'blob'];
export const ACTION_TYPES: readonly ActionType[] = ['feed', 'play', 'rest'];
export const COOLDOWN_MS = 30 * 60_000;
export const LOG_MAX = 20;
export const HUNGRY_BELOW = 20;

/** Points lost per hour. */
export const DECAY_PER_HOUR: Readonly<Stats> = { hunger: 4, happiness: 3, energy: 2 };

export interface Effect {
  stats: Partial<Stats>;
  xp: number;
}

export const EFFECTS: Readonly<Record<LogKind, Effect>> = {
  feed: { stats: { hunger: 30, happiness: 5 }, xp: 5 },
  play: { stats: { happiness: 25, energy: -10, hunger: -5 }, xp: 8 },
  rest: { stats: { energy: 35 }, xp: 3 },
  timer: { stats: { happiness: 10 }, xp: 5 },
  todo: { stats: { hunger: 10 }, xp: 3 },
  focus: { stats: {}, xp: 2 },
};

export const clamp = (n: number): number => Math.min(100, Math.max(0, n));

/** Stats after `elapsedMs` of linear decay; negative or zero elapsed time changes nothing. */
export function decay(stats: Stats, elapsedMs: number): Stats {
  const hours = Math.max(0, elapsedMs) / 3_600_000;
  return {
    hunger: clamp(stats.hunger - DECAY_PER_HOUR.hunger * hours),
    happiness: clamp(stats.happiness - DECAY_PER_HOUR.happiness * hours),
    energy: clamp(stats.energy - DECAY_PER_HOUR.energy * hours),
  };
}

export function applyEffect(stats: Stats, effect: Effect): Stats {
  return {
    hunger: clamp(stats.hunger + (effect.stats.hunger ?? 0)),
    happiness: clamp(stats.happiness + (effect.stats.happiness ?? 0)),
    energy: clamp(stats.energy + (effect.stats.energy ?? 0)),
  };
}

/** XP needed to reach `level` (level 1 = 0): 50, 150, 300, 500 ... */
export const xpForLevel = (level: number): number => 25 * level * (level - 1);

export function levelOf(xp: number): { level: number; into: number; need: number } {
  let level = 1;
  while (xp >= xpForLevel(level + 1)) level += 1;
  return { level, into: xp - xpForLevel(level), need: xpForLevel(level + 1) - xpForLevel(level) };
}

export function moodOf(s: Stats): Mood {
  if (s.happiness < 25 || (s.hunger < 25 && s.energy < 25)) return 'sad';
  if (s.hunger < 30) return 'hungry';
  if (s.energy < 30) return 'tired';
  if (s.happiness >= 70 && s.hunger >= 50 && s.energy >= 50) return 'happy';
  return 'content';
}

/** Remaining cooldown in ms (0 = ready). */
export function cooldownLeft(until: string | null, nowMs: number): number {
  if (!until) return 0;
  return Math.max(0, Date.parse(until) - nowMs);
}
