import type { Translate } from '@dash/contract';
import type { Snapshot } from '../manifest.js';
import { cooldownLeft, decay, levelOf, moodOf, type ActionType, type LogKind, type Mood, type Stats } from '../pet.js';

/** Stats now: the snapshot's values plus the linear decay since they were settled. */
export function statsNow(s: Snapshot, nowMs: number): Stats {
  return decay(s.stats, nowMs - Date.parse(s.at));
}

export function moodNow(s: Snapshot, nowMs: number): Mood {
  return moodOf(statsNow(s, nowMs));
}

export function levelNow(s: Snapshot) {
  return levelOf(s.xp);
}

/** Whole minutes (rounded up) until the action is ready; 0 = ready. */
export function waitMinutes(s: Snapshot, type: ActionType, nowMs: number): number {
  return Math.ceil(cooldownLeft(s.cooldowns[type], nowMs) / 60_000);
}

export function moodLabel(mood: Mood, t: Translate): string {
  const map: Record<Mood, string> = {
    happy: t('m.pet.mood.happy', 'Happy'),
    content: t('m.pet.mood.content', 'Content'),
    hungry: t('m.pet.mood.hungry', 'Hungry'),
    tired: t('m.pet.mood.tired', 'Tired'),
    sad: t('m.pet.mood.sad', 'Sad'),
  };
  return map[mood];
}

export function actionLabel(type: ActionType, t: Translate): string {
  const map: Record<ActionType, string> = {
    feed: t('m.pet.action.feed', 'Feed'),
    play: t('m.pet.action.play', 'Play'),
    rest: t('m.pet.action.rest', 'Rest'),
  };
  return map[type];
}

/** The log line for one entry. Manual actions name the person; event-sourced ones name what happened. */
export function logText(kind: LogKind, who: string | null, t: Translate): string {
  switch (kind) {
    case 'feed':
      return t('m.pet.log.feed', '{who} fed the pet', { who: who ?? '' });
    case 'play':
      return t('m.pet.log.play', '{who} played with the pet', { who: who ?? '' });
    case 'rest':
      return t('m.pet.log.rest', '{who} let the pet rest', { who: who ?? '' });
    case 'timer':
      return t('m.pet.log.timer', 'A timer finished');
    case 'todo':
      return t('m.pet.log.todo', 'A to-do was done');
    case 'focus':
      return t('m.pet.log.focus', 'A focus round started');
  }
}
