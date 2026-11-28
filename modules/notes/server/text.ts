import { z } from 'zod';

export const MAX_TEXT = 2000;
/** Longest text a snapshot carries; the detail pane loads the full note. */
export const SNAPSHOT_TEXT = 280;
const MAX_MENTIONS = 20;

/** Control characters other than tab and line feed are refused: notes are plain text with line breaks. */
const hasControl = (s: string): boolean =>
  [...s].some((c) => {
    const n = c.codePointAt(0) ?? 0;
    return (n < 0x20 && n !== 0x09 && n !== 0x0a) || n === 0x7f;
  });

export const NoteText = z
  .string()
  .trim()
  .min(1)
  .max(MAX_TEXT)
  .refine((s) => !hasControl(s), 'text contains control characters');

/** `@handle` tokens of a text, lower-cased, unique, in order of appearance. */
export function mentionedHandles(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/(^|[^\p{L}\p{N}_@.-])@([\p{L}\p{N}_](?:[\p{L}\p{N}_.-]{0,62}[\p{L}\p{N}_])?)/gu)) {
    const handle = (m[2] ?? '').toLowerCase();
    if (handle !== '') found.add(handle);
    if (found.size >= MAX_MENTIONS) break;
  }
  return [...found];
}

/** The first SNAPSHOT_TEXT code points, with an ellipsis when cut. */
export function excerpt(text: string): string {
  const chars = [...text];
  return chars.length <= SNAPSHOT_TEXT ? text : `${chars.slice(0, SNAPSHOT_TEXT).join('')}…`;
}
