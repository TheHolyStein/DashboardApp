import { describe, expect, it } from 'vitest';
import type { BookView } from '../manifest.js';
import { addDays, dayDiff, isDate, localDate } from '../server/dates.js';
import { applyPatch, cleanText, normalizeIsbn } from '../server/logic.js';

const book: BookView = {
  id: 'b', title: 'T', author: 'A', totalPages: 300, currentPage: 0, status: 'want', rating: null, startedOn: null, finishedOn: null,
};

describe('normalizeIsbn', () => {
  it('accepts valid ISBN-13 and ISBN-10 with separators', () => {
    expect(normalizeIsbn('978-0-441-47812-5')).toBe('9780441478125');
    expect(normalizeIsbn('0 441 47812 3')).toBe('0441478123');
    expect(normalizeIsbn('080442957x')).toBe('080442957X');
  });
  it('rejects bad checksums and shapes', () => {
    expect(normalizeIsbn('9780441478126')).toBeNull();
    expect(normalizeIsbn('0441478124')).toBeNull();
    expect(normalizeIsbn('12345')).toBeNull();
    expect(normalizeIsbn('../etc/passwd')).toBeNull();
  });
});

describe('cleanText', () => {
  it('strips control chars and angle brackets, collapses space, caps', () => {
    expect(cleanText('  <b>Hi</b>\n\tthere\u0000 ', 100)).toBe('b Hi /b there');
    expect(cleanText('abcdef', 3)).toBe('abc');
    expect(cleanText(42, 3)).toBe('');
  });
});

describe('dates', () => {
  it('computes local dates in a zone and does calendar math', () => {
    expect(localDate(new Date('2026-12-31T23:30:00Z'), 'Europe/Berlin')).toBe('2027-01-01');
    expect(localDate(new Date('2026-12-31T23:30:00Z'), 'Not/AZone')).toBe('2026-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(dayDiff('2026-12-12', '2026-12-10')).toBe(2);
    expect(isDate('2026-02-30')).toBe(false);
    expect(isDate('2026-02-28')).toBe(true);
  });
});

describe('applyPatch', () => {
  it('reading sets startedOn; finished sets page and finishedOn; leaving finished clears it', () => {
    const r = applyPatch(book, { status: 'reading' }, '2026-12-12') as BookView;
    expect(r).toMatchObject({ status: 'reading', startedOn: '2026-12-12', finishedOn: null });
    const f = applyPatch(r, { status: 'finished' }, '2026-12-13') as BookView;
    expect(f).toMatchObject({ status: 'finished', currentPage: 300, finishedOn: '2026-12-13', startedOn: '2026-12-12' });
    expect(applyPatch(f, { status: 'abandoned' }, '2026-12-13')).toMatchObject({ finishedOn: null });
  });
  it('rejects page beyond total, future dates and started after finished', () => {
    expect(typeof applyPatch(book, { currentPage: 301 }, '2026-12-12')).toBe('string');
    expect(typeof applyPatch(book, { totalPages: 10, currentPage: 20 }, '2026-12-12')).toBe('string');
    expect(typeof applyPatch(book, { startedOn: '2026-12-13' }, '2026-12-12')).toBe('string');
    expect(typeof applyPatch(book, { status: 'finished', startedOn: '2026-12-10', finishedOn: '2026-12-09' }, '2026-12-12')).toBe('string');
  });
});
