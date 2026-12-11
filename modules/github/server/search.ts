import { z } from 'zod';
import type { Settings, Snapshot } from '../manifest.js';

const DAY_MS = 86_400_000;
export const SEEN_DAYS = 60;
const MAX_DESCRIPTION = 300;
const MAX_README = 1500;
export const FULL_NAME_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

/** `today` (YYYY-MM-DD) shifted back by `days` days. */
export function shiftDate(today: string, days: number): string {
  return new Date(Date.parse(`${today}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
}

/** `today` minus one calendar month/year, clamped to the last day of a shorter month. */
function calendarBack(today: string, months: number): string {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) - months;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

const qualifier = (name: string, value: string): string => `${name}:${/^[A-Za-z0-9._-]+$/.test(value) ? value : `"${value.replaceAll('"', '')}"`}`;

/** The first date of the `window` ending on `today`. */
function windowStart(window: Settings['window'], today: string): string {
  switch (window) {
    case 'week':
      return shiftDate(today, 7);
    case 'month':
      return calendarBack(today, 1);
    case 'year':
      return calendarBack(today, 12);
  }
}

/** The search query, e.g. `created:>2026-10-12 stars:>=50 language:rust topic:cli`. `today` is the instance's local date. */
export function buildQuery(s: Settings, today: string): string {
  return [
    `created:>${windowStart(s.window, today)}`,
    `stars:>=${s.minStars}`,
    ...s.languages.map((l) => qualifier('language', l)),
    ...s.topics.map((t) => qualifier('topic', t)),
  ].join(' ');
}

/** Remote text to a single line of plain text: no tags, no control characters, bounded. */
export function plainText(raw: string, max: number): string {
  const text = raw
    .replace(/<(script|style)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ')
    .replace(/<[^>]*>?/g, ' ')
    .replace(/[<>]/g, ' ')
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(text).slice(0, max).join('');
}

/** A README (Markdown/HTML) reduced to plain text: no tags, links or images, no formatting marks. First 1500 chars. */
export function readmeToText(raw: string): string {
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?(-->|$)/g, '')
    .replace(/<(script|style)\b[\s\S]*?(<\/\1\s*>|$)/gi, '')
    .replace(/<[^>\n]*>?/g, '')
    .replace(/^ {0,3}(```|~~~).*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\[[^\]]+\]:\s*\S+.*$/gm, '')
    .replace(/^ {0,3}#{1,6}\s+/gm, '')
    .replace(/^ {0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '- ')
    .replace(/(\*\*|__|~~)/g, '')
    .replace(/[*`]/g, '')
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, '')
    .replace(/[<>]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return Array.from(text).slice(0, MAX_README).join('');
}

const Item = z.object({
  full_name: z.string(),
  description: z.string().nullable().optional(),
  stargazers_count: z.number().int().nonnegative(),
  language: z.string().nullable().optional(),
  topics: z.array(z.string()).optional(),
});
const SearchResult = z.object({ items: z.array(z.unknown()) });

/** Valid repositories from a search response, highest-starred first. Invalid entries are dropped. */
export function parseSearch(data: unknown, date: string): Snapshot[] {
  const top = SearchResult.safeParse(data);
  if (!top.success) return [];
  const out: Snapshot[] = [];
  for (const raw of top.data.items) {
    const it = Item.safeParse(raw);
    if (!it.success || !FULL_NAME_RE.test(it.data.full_name)) continue;
    const language = it.data.language ? plainText(it.data.language, 40) : '';
    out.push({
      fullName: it.data.full_name,
      description: plainText(it.data.description ?? '', MAX_DESCRIPTION),
      stars: it.data.stargazers_count,
      language: language === '' ? null : language,
      topics: (it.data.topics ?? []).filter((t) => /^[a-z0-9][a-z0-9-]{0,49}$/.test(t)).slice(0, 10),
      url: `https://github.com/${it.data.full_name}`, // built here, never the remote html_url
      date,
    });
  }
  return out.sort((a, b) => b.stars - a.stars);
}

/** The highest-starred repo not in `seen`. */
export function chooseRepo(repos: Snapshot[], seen: ReadonlySet<string>): Snapshot | undefined {
  return repos.find((r) => !seen.has(r.fullName));
}
