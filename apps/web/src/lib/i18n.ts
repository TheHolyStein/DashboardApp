import type { Translate } from '@dash/contract';
import { bumpLocaleTick, localeTick } from './locale-tick.svelte.js';

/** Replace `{var}` placeholders; unknown variables are left as written. */
export function interpolate(text: string, vars?: Record<string, string | number>): string {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : m)) : text;
}

let localeStrings: Record<string, string> = {};
let overlay: ((key: string) => string | undefined) | null = null;

/** Strings of the active app locale. Reactive: templates that called `t()` update when they change. */
export function setLocaleStrings(strings: Record<string, string>): void {
  localeStrings = strings;
  bumpLocaleTick();
}
export function lookupLocale(key: string): string | undefined {
  void localeTick.n;
  return Object.hasOwn(localeStrings, key) ? localeStrings[key] : undefined;
}

/** The language part of a BCP 47 tag, lower case: `de-AT` -> `de`. */
export const languageOf = (locale: string | null | undefined): string => (locale ?? '').toLowerCase().split(/[-_]/)[0] ?? '';

/**
 * The theme strings that belong to `locale`: the exact tag first (`de-AT`), then its language (`de`). Strings of any
 * other language are never used, so a theme's English voice cannot override German text.
 */
export function pickStrings(
  strings: Record<string, Record<string, string>>,
  locale: string | null | undefined,
): Record<string, string> | undefined {
  const tag = locale ?? 'en';
  if (Object.hasOwn(strings, tag)) return strings[tag];
  const lang = languageOf(tag);
  return Object.hasOwn(strings, lang) ? strings[lang] : undefined;
}

let applySeq = 0;
/**
 * Make `locale` the language of the UI: German strings (loaded on demand, so English users never download them) for
 * `de*`, none for anything else. Calls overtaken by a newer one are dropped.
 */
export async function applyLocale(locale: string | null | undefined): Promise<void> {
  const seq = ++applySeq;
  if (languageOf(locale) !== 'de') {
    setLocaleStrings({});
    return;
  }
  try {
    const { de } = await import('./locales/de.js');
    if (seq === applySeq) setLocaleStrings(de);
  } catch (e) {
    console.warn('German strings could not be loaded; the interface stays in English.', e);
    if (seq === applySeq) setLocaleStrings({});
  }
}
/** A string source consulted before the locale strings (the theme engine installs its theme strings here). */
export function setStringOverlay(fn: ((key: string) => string | undefined) | null): void {
  overlay = fn;
}

/** Translate `key`: overlay (theme) strings, then locale strings, then the fallback; with `{var}` interpolation. */
export const t: Translate = (key, fallback, vars) => interpolate(overlay?.(key) ?? lookupLocale(key) ?? fallback, vars);
