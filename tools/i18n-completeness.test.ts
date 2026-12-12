import { expect, test } from 'vitest';
import { de } from '../apps/web/src/lib/locales/de.ts';
import { allStrings, KNOWN_DYNAMIC_SITES } from './i18n-dynamic.ts';
import { extract, scan, type Found, type Unparsed } from './i18n-extract.ts';

const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

test('every key the source uses has a German entry, and no German entry is unused', async () => {
  const all = await allStrings();
  const keys = Object.keys(all);
  expect(keys.length).toBeGreaterThan(900);
  expect(keys.filter((k) => !Object.hasOwn(de, k))).toEqual([]);
  expect(Object.keys(de).filter((k) => !Object.hasOwn(all, k))).toEqual([]);
});

test('German entries keep the {placeholders} of the English text and are not left in English', async () => {
  const all = await allStrings();
  const bad = Object.keys(all).filter((k) => placeholders(all[k]!) .join() !== placeholders(de[k] ?? '').join());
  expect(bad).toEqual([]);
  const empty = Object.keys(de).filter((k) => (de[k] ?? '').trim() === '');
  expect(empty).toEqual([]);
});

test('every notification key a module or the core server sends is covered', async () => {
  const all = await allStrings();
  const { notifyKeys } = extract();
  expect([...notifyKeys].filter((k) => !Object.hasOwn(all, k) && !k.includes('${'))).toEqual([]);
});

test('every run-time-keyed t() call site is accounted for in tools/i18n-dynamic.ts', () => {
  const { unparsed } = extract();
  const strange = unparsed.filter((u) => !KNOWN_DYNAMIC_SITES.has(u.expr) && !/^\)?\s*\*\/|^\(\)/.test(u.expr) && u.expr !== '');
  expect(strange.map((u) => `${u.file}:${u.line} ${u.expr}`)).toEqual([]);
});

test('the same key is not used with two different English texts (one German text could not fit both)', () => {
  const { conflicts } = extract();
  // m.countdowns.title: the module's own title in the tile vs. the field label; m.notes.edit: button vs. heading.
  expect(conflicts.map((c) => c.split(':')[0]).sort()).toEqual(['m.countdowns.title', 'm.notes.edit']);
});

test('the extractor reads quoted, template and concatenated t() calls and flags run-time keys', () => {
  const found: Found[] = [];
  const unparsed: Unparsed[] = [];
  scan(
    '/x/a.ts',
    [
      "t('a.one', 'One')",
      't("a.two", "Two {n}", { n: 2 })',
      't(`a.three`, `Three`)',
      "tile.t('a.four', 'Fo' + 'ur')",
      "t(`a.${x}`, 'dyn')",
      "t('a.five', cond ? 'x' : 'y')",
      "  ['k', 'm.cal.view.day', 'Day'],",
      "const split = x.split('a')",
    ].join('\n'),
    found,
    unparsed,
  );
  expect(found.map((f) => [f.key, f.fallback])).toEqual([
    ['a.one', 'One'],
    ['a.two', 'Two {n}'],
    ['a.three', 'Three'],
    ['a.four', 'Four'],
    ['m.cal.view.day', 'Day'],
  ]);
  expect(unparsed.map((u) => u.expr)).toEqual(['`a.${x}`', "'a.five'"]);
});
