import { describe, expect, it } from 'vitest';
import { expand } from '../server/recurrence.js';
import { stored } from './helpers.js';

type Kind = 'utc' | 'floating' | 'berlin' | 'newyork' | 'date';

/** Wall-clock `YYYYMMDDTHHMMSS` of a UTC-based millisecond count used as plain wall arithmetic. */
const wall = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15);

function dt(name: string, ms: number, kind: Kind): string {
  if (kind === 'date') return `${name};VALUE=DATE:${wall(ms).slice(0, 8)}`;
  if (kind === 'utc') return `${name}:${wall(ms)}Z`;
  if (kind === 'floating') return `${name}:${wall(ms)}`;
  return `${name};TZID=${kind === 'berlin' ? 'Europe/Berlin' : 'America/New_York'}:${wall(ms)}`;
}

interface Case {
  kind: Kind;
  start: number; // wall ms
  hours: number; // duration
  rule: string;
  exdateWeeks?: number;
  overrideWeeks?: number;
  /** extra RDATEs, in days after the start */
  rdateDays?: number[];
}

function ics(c: Case): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//T//EN', 'BEGIN:VEVENT', 'UID:s', 'DTSTAMP:20200101T000000Z', dt('DTSTART', c.start, c.kind), dt('DTEND', c.start + c.hours * 3_600_000, c.kind), `RRULE:${c.rule}`, 'SUMMARY:S'];
  if (c.exdateWeeks !== undefined) lines.push(dt('EXDATE', c.start + c.exdateWeeks * 7 * 86_400_000, c.kind));
  for (const d of c.rdateDays ?? []) lines.push(dt('RDATE', c.start + d * 86_400_000, c.kind));
  lines.push('END:VEVENT');
  if (c.overrideWeeks !== undefined) {
    const at = c.start + c.overrideWeeks * 7 * 86_400_000;
    const shift = c.kind === 'date' ? 86_400_000 : 3_600_000; // an all-day occurrence moves by a day
    lines.push('BEGIN:VEVENT', 'UID:s', 'DTSTAMP:20200101T000000Z', dt('RECURRENCE-ID', at, c.kind), dt('DTSTART', at + shift, c.kind), dt('DTEND', at + 2 * shift, c.kind), 'SUMMARY:Moved', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR', '');
  return lines.join('\r\n');
}

const run = (c: Case, from: string, to: string, noSkip: boolean): string[] =>
  expand([stored(ics(c), 's')], new Date(from), new Date(to), 5000, { truncated: false, noSkip }).map((o) => `${o.recurrenceId}|${o.startUtc}|${o.endUtc}|${o.title}`);

/** 244 of the 400 seeded windows hold occurrences; the floor keeps the comparison from becoming trivially true. */
const NON_EMPTY_MIN = 200;

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/** Deterministic pseudo-random numbers (mulberry32). */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cases(n: number): Array<{ c: Case; from: string; to: string }> {
  const r = rng(20271210);
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)]!;
  const out: Array<{ c: Case; from: string; to: string }> = [];
  for (let i = 0; i < n; i++) {
    const freq = pick(['DAILY', 'WEEKLY', 'WEEKLY']);
    const parts = [`FREQ=${freq}`];
    const interval = 1 + Math.floor(r() * 4);
    if (interval > 1) parts.push(`INTERVAL=${interval}`);
    if (r() < 0.6) {
      const days = DAYS.filter(() => r() < 0.4);
      if (days.length > 0) parts.push(`BYDAY=${days.join(',')}`);
    }
    if (freq === 'WEEKLY' && r() < 0.5) parts.push(`WKST=${pick(['MO', 'SU'])}`);
    if (freq === 'DAILY' && r() < 0.2) parts.push(`BYMONTH=${pick(['1,4,7,10', '3', '6,12'])}`);
    if (freq === 'DAILY' && r() < 0.1) parts.push(`BYMONTHDAY=${pick(['1,15', '31', '10,20,30'])}`);
    const kind = pick<Kind>(['utc', 'floating', 'berlin', 'newyork', 'date']);
    const startDay = Date.UTC(2019, 6, 1) + Math.floor(r() * 900) * 86_400_000; // any weekday, 2019 to 2021
    const start = kind === 'date' ? startDay : startDay + Math.floor(r() * 24) * 3_600_000 + pick([0, 0, 30]) * 60_000;
    if (r() < 0.25) parts.push(`UNTIL=${wall(start + Math.floor(1 + r() * 3000) * 86_400_000).slice(0, 8)}`);
    const c: Case = { kind, start, hours: kind === 'date' ? pick([24, 24, 72]) : pick([1, 1, 26, 50]), rule: parts.join(';') };
    if (r() < 0.4) c.exdateWeeks = Math.floor(r() * 400);
    if (r() < 0.4) c.overrideWeeks = Math.floor(r() * 400);
    // RDATEs before, inside and far after the skipped stretch
    if (r() < 0.25) c.rdateDays = [1 + Math.floor(r() * 10), Math.floor(r() * 3000), Math.floor(r() * 7300)];
    // windows from one month to twenty years out, one to three weeks long
    const fromMs = Date.UTC(2020, 1, 1) + (30 + Math.floor(r() * 365 * 20)) * 86_400_000;
    out.push({ c, from: new Date(fromMs).toISOString(), to: new Date(fromMs + (7 + Math.floor(r() * 15)) * 86_400_000).toISOString() });
  }
  return out;
}

describe('skipping ahead in old DAILY and WEEKLY series', () => {
  const reported: Array<[string, Case, string, string]> = [
    ['weekly, Berlin', { kind: 'berlin', start: Date.UTC(2020, 0, 6, 9), hours: 1, rule: 'FREQ=WEEKLY' }, '2030-02-20T00:00:00Z', '2030-03-12T00:00:00Z'],
    ['weekly, UTC', { kind: 'utc', start: Date.UTC(2020, 0, 6, 9), hours: 1, rule: 'FREQ=WEEKLY' }, '2030-02-20T00:00:00Z', '2030-03-12T00:00:00Z'],
    ['daily every 3rd day', { kind: 'berlin', start: Date.UTC(2020, 0, 1, 9), hours: 1, rule: 'FREQ=DAILY;INTERVAL=3' }, '2030-02-24T00:00:00Z', '2030-03-08T00:00:00Z'],
    ['every 2nd week MO,WE from a Wednesday', { kind: 'berlin', start: Date.UTC(2020, 0, 8, 9), hours: 1, rule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE' }, '2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z'],
    ['weekly all-day', { kind: 'date', start: Date.UTC(2020, 0, 6), hours: 24, rule: 'FREQ=WEEKLY' }, '2030-02-20T00:00:00Z', '2030-03-12T00:00:00Z'],
    ['all-day every 3rd day', { kind: 'date', start: Date.UTC(2020, 0, 1), hours: 24, rule: 'FREQ=DAILY;INTERVAL=3' }, '2030-02-24T00:00:00Z', '2030-03-08T00:00:00Z'],
    ['all-day every 2nd week TU,FR, with an override and an EXDATE', { kind: 'date', start: Date.UTC(2020, 0, 7), hours: 24, rule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,FR', exdateWeeks: 366, overrideWeeks: 368 }, '2027-01-01T00:00:00Z', '2027-03-01T00:00:00Z'],
    ['weekly with RDATEs around the window', { kind: 'berlin', start: Date.UTC(2020, 0, 6, 9), hours: 1, rule: 'FREQ=WEEKLY', rdateDays: [3, 2560, 2563, 4000] }, '2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z'],
  ];

  it.each(reported)('reported case: %s', (_name, c, from, to) => {
    const plain = run(c, from, to, true);
    expect(plain.length).toBeGreaterThan(0);
    expect(run(c, from, to, false)).toEqual(plain);
  });

  it('gives exactly the plain expansion for 400 generated series and windows', () => {
    const bad: string[] = [];
    let compared = 0;
    let nonEmpty = 0;
    const kinds = new Set<Kind>();
    for (const { c, from, to } of cases(400)) {
      const plain = run(c, from, to, true);
      const fast = run(c, from, to, false);
      compared++;
      if (plain.length > 0) {
        nonEmpty++;
        kinds.add(c.kind);
      }
      if (JSON.stringify(plain) !== JSON.stringify(fast)) bad.push(`${c.kind} ${wall(c.start)} ${c.rule} ${c.hours}h ex${c.exdateWeeks} ov${c.overrideWeeks} [${from}..${to}]`);
    }
    expect({ compared, differing: bad.length, first: bad.slice(0, 3) }).toEqual({ compared: 400, differing: 0, first: [] });
    // the comparison is not trivially true: most windows hold occurrences, of every kind of start
    expect(nonEmpty).toBeGreaterThan(NON_EMPTY_MIN);
    expect([...kinds].sort()).toEqual(['berlin', 'date', 'floating', 'newyork', 'utc']);
  }, 120_000);

  it('HOURLY series (windows reachable by plain iteration) match as well', () => {
    const r = rng(7);
    const bad: string[] = [];
    for (let i = 0; i < 40; i++) {
      const kind = (['utc', 'floating', 'berlin', 'newyork'] as Kind[])[Math.floor(r() * 4)]!;
      const interval = 1 + Math.floor(r() * 4);
      const c: Case = { kind, start: Date.UTC(2020, 0, 1) + Math.floor(r() * 400) * 3_600_000, hours: 1, rule: `FREQ=HOURLY;INTERVAL=${interval}${r() < 0.5 ? ';BYDAY=MO,TH' : ''}` };
      const from = new Date(c.start + (10 + Math.floor(r() * 40)) * 86_400_000);
      const to = new Date(from.getTime() + 3 * 86_400_000);
      const plain = run(c, from.toISOString(), to.toISOString(), true);
      if (JSON.stringify(plain) !== JSON.stringify(run(c, from.toISOString(), to.toISOString(), false))) bad.push(c.rule);
    }
    expect(bad).toEqual([]);
  });

  it('a COUNT rule is not skipped (its count starts at the beginning)', () => {
    const c: Case = { kind: 'berlin', start: Date.UTC(2020, 0, 6, 9), hours: 1, rule: 'FREQ=WEEKLY;COUNT=3' };
    expect(run(c, '2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z', false)).toEqual([]);
    expect(run(c, '2020-01-01T00:00:00Z', '2020-02-01T00:00:00Z', false)).toHaveLength(3);
  });
});
