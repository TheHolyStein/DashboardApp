/** Fixed palette; every entry has at least 4.5:1 contrast against white text (checked in test). */
export const USER_PALETTE: readonly string[] = [
  '#b91c1c', '#c2410c', '#a16207', '#15803d', '#0f766e', '#0369a1', '#1d4ed8', '#6d28d9', '#a21caf', '#be185d',
];

/** Deterministic colour for a user id (FNV-1a hash). */
export function userColor(id: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return USER_PALETTE[h % USER_PALETTE.length]!;
}

/** First letters of the first two words, upper-cased; `?` for an empty name. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return words.slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join('');
}
