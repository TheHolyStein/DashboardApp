import { z } from 'zod';
import { ICON_KEYS, type IconKey } from '@dash/contract';
import { defineManifest } from '@dash/module-kit';

export const MAX_LINKS = 40;
const MAX_URL_LENGTH = 2048;

// One emoji: a flag pair, or a pictographic base with optional skin tone and ZWJ-joined parts.
const EMOJI_RE =
  /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}\p{Emoji_Modifier}?\ufe0f?(?:\u200d\p{Extended_Pictographic}\p{Emoji_Modifier}?\ufe0f?)*)$/u;

/** Theme icon key, the empty string (default icon) or a single emoji. */
export function isIconValue(icon: string): boolean {
  return icon === '' || (ICON_KEYS as readonly string[]).includes(icon) || EMOJI_RE.test(icon);
}

export function isIconKey(icon: string): icon is IconKey {
  return (ICON_KEYS as readonly string[]).includes(icon);
}

/**
 * `http:` and `https:` addresses, or an in-app path that starts with exactly one `/`. Protocol-relative
 * (`//host`) and backslash paths are rejected: browsers read them as other hosts. Anything else, notably
 * `javascript:` and `data:`, is rejected.
 */
export function isAllowedUrl(url: string): boolean {
  if (url.length === 0 || url.length > MAX_URL_LENGTH) return false;
  if (url.startsWith('/')) return /^\/(?![/\\])[^\s\p{Cc}\\]*$/u.test(url);
  if (/[\s\p{Cc}\\]/u.test(url)) return false;
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/** One quick link. `url` is an absolute http(s) address or an in-app path such as `/network`. */
export const link = z.object({
  label: z.string().trim().min(1).max(80),
  url: z
    .string()
    .trim()
    .max(MAX_URL_LENGTH)
    .refine(isAllowedUrl, { message: 'URL must be http(s):// or a path that starts with a single /' }),
  icon: z
    .string()
    .trim()
    .max(16)
    .refine(isIconValue, { message: 'Icon must be a theme icon key or one emoji' })
    .default(''),
  newTab: z.boolean().default(false),
});
export type Link = z.infer<typeof link>;

/** Per-instance settings. */
export const settings = z.object({
  links: z.array(link).max(MAX_LINKS).default([]),
  layout: z.enum(['grid', 'list']).default('grid'),
});
export type Settings = z.infer<typeof settings>;

export default defineManifest({
  id: 'links',
  name: 'Quick links',
  description: 'An icon grid of your own quick links to pages on this dashboard and to websites.',
  version: '0.1.0',
  icon: 'link',
  scope: 'user',
  multiInstance: true,
  tile: { default: { w: 3, h: 2 }, min: { w: 1, h: 1 }, max: { w: 12, h: 4 } },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [],
  publishes: [],
  subscribes: [],
  outbound: [],
});
