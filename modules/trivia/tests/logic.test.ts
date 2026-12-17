import { describe, expect, it } from 'vitest';
import { decodeEntities, plain } from '../server/text.js';
import { addDays, localDay, shuffleWith, streak } from '../server/day.js';
import { BUNDLED } from '../server/bundled.js';

describe('entities', () => {
  it('decodes named and numeric entities once, as plain text', () => {
    expect(decodeEntities('&quot;L&eacute;on&quot; &amp; &#039;x&#039; &#x3F; &#8364;')).toBe('"Léon" & \'x\' ? €');
    expect(decodeEntities('&amp;lt;b&amp;gt;')).toBe('&lt;b&gt;');
    expect(decodeEntities('&bogus; &#0; &#xD800;')).toBe('&bogus;  ');
  });
  it('plain strips control chars and caps length', () => {
    expect(plain('a\u0000b\n  c', 50)).toBe('a b c');
    expect(plain('x'.repeat(20), 10)).toHaveLength(10);
  });
});

describe('days', () => {
  it('localDay uses the zone', () => {
    const at = new Date('2026-12-12T23:30:00Z');
    expect(localDay(at, 'UTC')).toBe('2026-12-12');
    expect(localDay(at, 'Europe/Berlin')).toBe('2026-12-13');
    expect(localDay(at, 'Nope/Zone')).toBe('2026-12-12');
  });
  it('shuffleWith uses the injected source and is a permutation', () => {
    const zero = shuffleWith(['a', 'b', 'c', 'd'], () => 0);
    expect(shuffleWith(['a', 'b', 'c', 'd'], () => 0)).toEqual(zero);
    expect([...zero].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(shuffleWith(['a', 'b', 'c', 'd'], () => 0.99)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('streak counts back from today, or from yesterday while open', () => {
    const days = new Set(['2026-12-10', '2026-12-11']);
    expect(streak(days, '2026-12-12')).toBe(2);
    expect(streak(new Set([...days, '2026-12-12']), '2026-12-12')).toBe(3);
    expect(streak(days, '2026-12-13')).toBe(0);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('bundles are well formed', () => {
    expect(BUNDLED).toHaveLength(15);
    for (const b of BUNDLED) expect(new Set([b.correct, ...b.wrong]).size).toBe(4);
  });
});
