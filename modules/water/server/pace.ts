/** A "glass" for the behind-pace test, in ml. */
export const GLASS_ML = 250;

export type Window = { wakeMin: number; sleepMin: number };

/** Linear target at `nowMin` (minutes since midnight): 0 before wake, the full goal from sleep on. */
export function expectedMl(goalMl: number, w: Window, nowMin: number): number {
  const span = w.sleepMin - w.wakeMin;
  if (span <= 0 || nowMin <= w.wakeMin) return 0;
  if (nowMin >= w.sleepMin) return goalMl;
  return (goalMl * (nowMin - w.wakeMin)) / span;
}

/** True strictly inside the waking window. */
export function isAwake(w: Window, nowMin: number): boolean {
  return nowMin >= w.wakeMin && nowMin < w.sleepMin;
}

/** Behind pace by more than one glass. */
export function isBehind(totalMl: number, goalMl: number, w: Window, nowMin: number): boolean {
  return expectedMl(goalMl, w, nowMin) - totalMl > GLASS_ML;
}

/** Index of the `everyMin`-minute slot since wake; a reminder is deduped per (day, slot). */
export function slotOf(w: Window, nowMin: number, everyMin: number): number {
  return Math.floor(Math.max(0, nowMin - w.wakeMin) / Math.max(1, everyMin));
}
