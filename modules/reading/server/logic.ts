import type { BookView, Status } from '../manifest.js';
import { dayDiff, isDate } from './dates.js';

/** Strips everything but digits and a trailing X; returns null unless the checksum of an ISBN-10 or ISBN-13 holds. */
export function normalizeIsbn(input: string): string | null {
  const s = input.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (10 - i) * (s[i] === 'X' ? 10 : Number(s[i]));
    return sum % 11 === 0 ? s : null;
  }
  if (/^\d{13}$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 13; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
    return sum % 10 === 0 ? s : null;
  }
  return null;
}

/** Plain text from upstream: no control characters or angle brackets, single spaces, capped. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export type Patch = {
  title?: string | undefined;
  author?: string | undefined;
  totalPages?: number | undefined;
  currentPage?: number | undefined;
  status?: Status | undefined;
  rating?: number | null | undefined;
  startedOn?: string | null | undefined;
  finishedOn?: string | null | undefined;
};

/** Applies a patch and the status rules; returns the new book or an error text (a 422). `today` is the owner's local date. */
export function applyPatch(book: BookView, patch: Patch, today: string): BookView | string {
  const next: BookView = { ...book };
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.author !== undefined) next.author = patch.author;
  if (patch.totalPages !== undefined) next.totalPages = patch.totalPages;
  if (patch.rating !== undefined) next.rating = patch.rating;
  if (patch.currentPage !== undefined) next.currentPage = patch.currentPage;
  if (patch.status !== undefined && patch.status !== book.status) {
    next.status = patch.status;
    if (patch.status === 'reading') next.startedOn ??= today;
    if (patch.status === 'finished') {
      if (patch.currentPage === undefined) next.currentPage = next.totalPages;
      next.finishedOn ??= today;
    }
  }
  if (patch.startedOn !== undefined) next.startedOn = patch.startedOn;
  if (patch.finishedOn !== undefined) next.finishedOn = patch.finishedOn;
  if (next.status !== 'finished') next.finishedOn = null;
  else next.finishedOn ??= today;

  if (next.currentPage > next.totalPages) return 'the current page is beyond the total pages';
  for (const d of [next.startedOn, next.finishedOn]) {
    if (d === null) continue;
    if (!isDate(d)) return 'not a calendar date';
    if (dayDiff(d, today) > 0) return 'a date cannot be in the future';
  }
  if (next.startedOn && next.finishedOn && next.startedOn > next.finishedOn) return 'started after finished';
  return next;
}
