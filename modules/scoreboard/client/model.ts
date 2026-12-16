/** Parses a score field: empty counts 0; anything but a whole number in range is rejected (null). */
export function parseScore(text: string, max = 1_000_000): number | null {
  const s = text.trim();
  if (s === '') return 0;
  if (!/^[+-]?\d+$/.test(s)) return null;
  const n = Number(s);
  return Math.abs(n) <= max ? n : null;
}

/** Keys of the players that tie for the best total, for one game's rule. */
export function rankClass(leader: boolean, over: boolean): string {
  return leader ? (over ? 'winner' : 'leader') : '';
}
