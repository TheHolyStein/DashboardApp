import ICAL from 'ical.js';
import { DashError } from '@dash/contract';
import {
  intlVTimezone,
  isIanaZone,
  utcToWall,
  windowsToIana,
  wallMsOf,
  wallToUtc,
  type Zone,
} from './zones.js';

/**
 * Event shape used by the API and by `toVEvent`.
 *
 * `start` / `end` are local wall-clock strings in `timeZone`: `YYYY-MM-DDTHH:mm:ss` for timed events and
 * `YYYY-MM-DD` for all-day events (where `end` is exclusive, as DTEND is in ICS). `timeZone` is an IANA name, `UTC`,
 * or `floating` (no zone: the same wall clock everywhere; used for all-day events and zone-less imports).
 * `exdates` use the same wall-clock form as `start`.
 */
export interface EventInput {
  title: string;
  description?: string;
  location?: string;
  start: string;
  end: string;
  allDay: boolean;
  timeZone: string;
  rrule?: string | null;
  exdates?: string[];
}

export interface ParsedEvent {
  uid: string;
  /** '' for the master; for an override the original start of the instance (UTC `…Z`, or a date for all-day). */
  recurrenceId: string;
  title: string;
  description: string;
  location: string;
  start: string;
  end: string;
  allDay: boolean;
  timeZone: string;
  rrule: string | null;
  exdates: string[];
}

/** A component of a parsed resource with everything the index and the expander need. */
export interface ResourceEvent {
  parsed: ParsedEvent;
  zone: Zone;
  /** UTC epoch ms (all-day: midnight UTC of the date). */
  startMs: number;
  endMs: number;
  cancelled: boolean;
  isPrivate: boolean;
  /** Master with RRULE or RDATE. */
  recurring: boolean;
  vevent: ICAL.Component;
  dtstart: ICAL.Time;
}

export interface Resource {
  uid: string;
  events: ResourceEvent[];
  /** The parsed VCALENDAR the events belong to (with VTIMEZONEs for every TZID used). */
  root: ICAL.Component;
}

type JCal = [string, unknown[], unknown[]];

function parseComponent(text: string): ICAL.Component {
  const jcal: unknown = ICAL.parse(text);
  return new ICAL.Component(jcal as JCal);
}

const DAY_MS = 86_400_000;
const MAX_ICS_BYTES = 1_000_000;
const MAX_RRULE_COUNT = 10_000;
/** Components (VEVENTs: master plus overrides) in one resource. */
export const MAX_RESOURCE_EVENTS = 1000;
/** EXDATE and RDATE values on one event. */
const MAX_DATE_LIST = 2000;
/** Zone tables are built for at most this many years: each year costs ~365 Intl lookups per zone. */
const MAX_ZONE_YEARS = 60;

function invalid(message: string): DashError {
  return new DashError('invalid', message);
}

/** A per-resource limit (rule frequency, COUNT, a rule ical.js cannot expand, component or date-list caps). A feed import skips such a resource; local writes reject it. */
export class ResourceLimitError extends DashError {
  readonly limit = true;
  constructor(message: string) {
    super('invalid', message);
  }
}

const BY_RANGES: Record<string, [number, number, boolean]> = {
  // part: [lowest absolute value, highest absolute value, negative values allowed]
  BYSECOND: [0, 60, false],
  BYMINUTE: [0, 59, false],
  BYHOUR: [0, 23, false],
  BYMONTHDAY: [1, 31, true],
  BYYEARDAY: [1, 366, true],
  BYWEEKNO: [1, 53, true],
  BYMONTH: [1, 12, false],
  BYSETPOS: [1, 366, true],
};
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Largest distance in days between two dates matching month, day of month and weekday, over one 400-year cycle. */
function maxGapDays(months: number[], monthDays: number[], weekdays: string[]): number {
  const wanted = new Set(weekdays.map((d) => WEEKDAYS.indexOf(d.slice(-2))));
  const inMonths = new Set(months);
  const CYCLE = 146_097; // days in 400 Gregorian years
  let first = -1;
  let last = -1;
  let gap = 0;
  const t = new Date(Date.UTC(2000, 0, 1));
  for (let i = 0; i < CYCLE; i++, t.setUTCDate(t.getUTCDate() + 1)) {
    const m = t.getUTCMonth() + 1;
    if (!inMonths.has(m) || !wanted.has(t.getUTCDay())) continue;
    const day = t.getUTCDate();
    const length = new Date(Date.UTC(t.getUTCFullYear(), m, 0)).getUTCDate();
    if (!monthDays.some((d) => (d > 0 ? d === day : length + d + 1 === day))) continue;
    if (first < 0) first = i;
    else gap = Math.max(gap, i - last);
    last = i;
  }
  return first < 0 ? Number.POSITIVE_INFINITY : Math.max(gap, CYCLE - last + first);
}

/**
 * Refuses rules that RFC 5545 forbids, rules that can never produce an instance after DTSTART, and rules ical.js
 * cannot expand. Unpatched, ical.js 2 looped forever inside one `next()` for rules whose filters never match (an HOURLY
 * or DAILY rule with an impossible or negative BYMONTHDAY, BYWEEKNO outside YEARLY, a numbered BYDAY below MONTHLY, a
 * whole-week DAILY interval whose BYDAY leaves out DTSTART's weekday, ...). patches/ical.js@2.2.1.patch now caps that
 * loop; refusing such rules here keeps them out of storage instead of paying the cap on every read. BYYEARDAY outside
 * YEARLY and out-of-range values make ical.js throw instead.
 */
export function checkRule(rule: ICAL.Recur, dtstart: ICAL.Time): void {
  const freq = rule.freq;
  const part = (name: string): unknown[] => rule.getComponent(name) as unknown[];
  for (const [name, [lo, hi, negative]] of Object.entries(BY_RANGES)) {
    for (const v of part(name)) {
      const n = typeof v === 'number' ? v : Number.NaN;
      if (!Number.isInteger(n) || Math.abs(n) < lo || Math.abs(n) > hi || (n < 0 && !negative)) throw new ResourceLimitError(`bad RRULE: ${name} value ${String(v)}`);
    }
  }
  if (part('BYWEEKNO').length > 0 && freq !== 'YEARLY') throw new ResourceLimitError('bad RRULE: BYWEEKNO is only allowed with FREQ=YEARLY');
  if (part('BYYEARDAY').length > 0 && freq !== 'YEARLY') throw new ResourceLimitError('RRULE BYYEARDAY is only supported with FREQ=YEARLY');
  if (part('BYMONTHDAY').length > 0 && freq === 'WEEKLY') throw new ResourceLimitError('bad RRULE: BYMONTHDAY is not allowed with FREQ=WEEKLY');
  const byday = part('BYDAY').map(String);
  if (byday.some((d) => !/^[+-]?\d{0,2}(MO|TU|WE|TH|FR|SA|SU)$/.test(d))) throw new ResourceLimitError('bad RRULE: BYDAY');
  const ordinal = byday.filter((d) => /\d/.test(d));
  if (ordinal.length > 0) {
    if (freq !== 'MONTHLY' && freq !== 'YEARLY') throw new ResourceLimitError('bad RRULE: a numbered BYDAY is only allowed with FREQ=MONTHLY or YEARLY');
    const limit = freq === 'MONTHLY' || part('BYMONTH').length > 0 ? 5 : 53;
    if (ordinal.some((d) => {
      const n = Math.abs(Number.parseInt(d, 10));
      return n === 0 || n > limit;
    })) throw new ResourceLimitError('bad RRULE: BYDAY number out of range');
    // ical.js can loop forever on a numbered BYDAY combined with BYSETPOS (two ways of saying "the n-th")
    if (part('BYSETPOS').length > 0) throw new ResourceLimitError('RRULE BYSETPOS together with a numbered BYDAY is not supported');
  }
  if (freq === 'HOURLY' && dtstart.isDate) throw new ResourceLimitError('RRULE FREQ=HOURLY needs a start with a time of day');
  const monthDays = part('BYMONTHDAY') as number[];
  if ((freq === 'HOURLY' || freq === 'DAILY') && monthDays.some((d) => d < 0)) throw new ResourceLimitError('RRULE BYMONTHDAY below zero is only supported with FREQ=MONTHLY or YEARLY');
  const byMonth = part('BYMONTH') as number[];
  const months = byMonth.length > 0 ? byMonth : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  if (monthDays.length > 0 && !months.some((m) => monthDays.some((d) => Math.abs(d) <= (DAYS_IN_MONTH[m - 1] ?? 0)))) throw new ResourceLimitError('bad RRULE: BYMONTH and BYMONTHDAY never match');
  // BYMONTH, BYMONTHDAY and BYDAY together can leave decades between instances ("Monday 29 February"): longer than
  // ical.js searches (its own YEARLY stop after 28 empty years, the patch's caps below YEARLY), so later instances
  // would be lost without a word. Dense ones are common in holiday feeds (US Election Day, Buß- und Bettag), so
  // only a rule whose matching days lie further apart than ical.js searches (8 years for HOURLY, 27 otherwise)
  // somewhere in the 400-year Gregorian cycle is refused.
  if (byMonth.length > 0 && monthDays.length > 0 && byday.length > 0) {
    const searchedYears = freq === 'HOURLY' ? 8 : 27;
    if (ordinal.length > 0 || maxGapDays(byMonth, monthDays, byday) > searchedYears * 365) throw new ResourceLimitError('RRULE BYMONTH, BYMONTHDAY and BYDAY together leave years between instances');
  }
  // A DAILY interval of whole weeks (HOURLY: 168 hours) only ever lands on DTSTART's weekday.
  const interval = Math.max(1, rule.interval || 1);
  const wholeWeeks = (freq === 'DAILY' && interval % 7 === 0) || (freq === 'HOURLY' && interval % 168 === 0);
  if (wholeWeeks && byday.length > 0 && !byday.includes(WEEKDAYS[dtstart.dayOfWeek() - 1] ?? '')) throw new ResourceLimitError('bad RRULE: the interval never reaches a BYDAY weekday');
}

export function wallString(wallMs: number, allDay: boolean): string {
  const iso = new Date(wallMs).toISOString();
  return allDay ? iso.slice(0, 10) : iso.slice(0, 19);
}

/** Parses `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm:ss` into wall ms; throws invalid. */
export function parseWall(text: string, allDay: boolean): number {
  const m = allDay
    ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
    : /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(text);
  if (!m) throw invalid(`bad ${allDay ? 'date' : 'date-time'} "${text}"`);
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? '0', m[5] ?? '0', m[6] ?? '0'].map(Number) as [
    number, number, number, number, number, number,
  ];
  const ms = Date.UTC(y, mo - 1, d, h, mi, s);
  if (wallString(ms, allDay) !== text) throw invalid(`bad ${allDay ? 'date' : 'date-time'} "${text}"`);
  return ms;
}

function zoneName(zone: Zone): string {
  if (zone.tzid === 'UTC' || zone.tzid === 'Z') return 'UTC';
  if (zone.tzid === 'floating' || !zone.tzid) return 'floating';
  // Outlook writes Windows zone names; the API and the editor speak IANA.
  return (!isIanaZone(zone.tzid) ? windowsToIana(zone.tzid) : undefined) ?? zone.tzid;
}

function timeWall(t: ICAL.Time): number {
  return wallMsOf({ year: t.year, month: t.month, day: t.day, hour: t.isDate ? 0 : t.hour, minute: t.isDate ? 0 : t.minute, second: t.isDate ? 0 : t.second });
}

/** Years mentioned by date-times in the text, widened by one on both sides. */
function yearSpan(ics: string): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const m of ics.matchAll(/(?:^|[:;=,])(\d{4})[01]\d[0-3]\d(?:T[0-2]\d[0-5]\d[0-6]\dZ?)?(?=$|[,;\r\n])/gm)) {
    const y = Number(m[1]);
    if (y < 1970 || y > 2100) continue;
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  if (lo > hi) return [2000, 2040];
  // A file that mentions 1970 and 2100 does not get a table for every year in between: the latest MAX_ZONE_YEARS count.
  return [Math.max(lo, hi - MAX_ZONE_YEARS) - 1, hi + 1];
}

/** Date-time properties of a VEVENT that may carry a TZID. */
function tzidsOf(root: ICAL.Component): Set<string> {
  const out = new Set<string>();
  for (const ve of root.getAllSubcomponents('vevent')) {
    for (const prop of ve.getAllProperties()) {
      const tzid = prop.getParameter('tzid');
      if (typeof tzid === 'string' && tzid) out.add(tzid);
    }
  }
  return out;
}

const zoneTables = new Map<string, string>();
const ZONE_TABLE_CACHE = 64;

/** The VTIMEZONE text of an IANA zone for a span of years. Building it costs ~365 Intl lookups per year, and a calendar holds hundreds of events in the same few zones. */
function zoneTable(iana: string, lo: number, hi: number): string {
  const key = `${iana}|${lo}|${hi}`;
  const hit = zoneTables.get(key);
  if (hit !== undefined) return hit;
  const text = intlVTimezone(iana, lo, hi, false);
  if (zoneTables.size >= ZONE_TABLE_CACHE) zoneTables.delete(zoneTables.keys().next().value as string);
  zoneTables.set(key, text);
  return text;
}

function parseRoot(text: string, toYear?: number): ICAL.Component {
  if (typeof text !== 'string' || text.trim() === '') throw invalid('empty calendar data');
  // A UTF-8 byte order mark is not part of the calendar text; the caller keeps the bytes as sent.
  const ics = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (ics.length > MAX_ICS_BYTES || Buffer.byteLength(ics, 'utf8') > MAX_ICS_BYTES) throw invalid('calendar data is too large');
  let root: ICAL.Component;
  try {
    root = parseComponent(ics);
  } catch (e) {
    throw invalid(`malformed calendar data: ${e instanceof Error ? e.message : 'parse error'}`);
  }
  if (root.name !== 'vcalendar') throw invalid('not a VCALENDAR');

  // Zones the file does not define come from the IANA data of the runtime.
  const [lo, hi] = yearSpan(ics);
  for (const tzid of tzidsOf(root)) {
    if (root.getTimeZoneByID(tzid)) continue;
    // A Windows zone name the file does not define gets a table built from its IANA zone, kept under the file's own TZID.
    const iana = isIanaZone(tzid) ? tzid : windowsToIana(tzid);
    if (iana === undefined) throw invalid(`unknown time zone "${tzid}" and the file does not define it`);
    const text = zoneTable(iana, lo, Math.max(hi, toYear ?? hi)).replace(`TZID:${iana}`, `TZID:${tzid}`);
    root.addSubcomponent(parseComponent(text));
  }
  return root;
}

function requireTime(prop: ICAL.Property | null, what: string): ICAL.Time {
  const value: unknown = prop?.getFirstValue();
  if (!(value instanceof ICAL.Time)) throw invalid(`missing or bad ${what}`);
  return value;
}

function recurrenceKey(t: ICAL.Time): string {
  if (t.isDate) return wallString(timeWall(t), true);
  const utc = wallToUtc(t.zone, timeWall(t));
  return `${new Date(utc).toISOString().slice(0, 19)}Z`;
}

function toMs(t: ICAL.Time): number {
  return t.isDate ? timeWall(t) : wallToUtc(t.zone, timeWall(t));
}

function readEvent(ve: ICAL.Component): ResourceEvent {
  const uid = ve.getFirstPropertyValue('uid');
  if (typeof uid !== 'string' || uid === '') throw invalid('VEVENT without UID');
  const dtstart = requireTime(ve.getFirstProperty('dtstart'), 'DTSTART');
  const allDay = dtstart.isDate;
  const zone = dtstart.zone;
  const startMs = toMs(dtstart);

  let endMs: number;
  const dtendProp = ve.getFirstProperty('dtend');
  const durationProp = ve.getFirstProperty('duration');
  if (dtendProp) {
    const dtend = requireTime(dtendProp, 'DTEND');
    if (dtend.isDate !== allDay) throw invalid('DTSTART and DTEND must both be dates or both be date-times');
    endMs = toMs(dtend);
  } else if (durationProp) {
    const d: unknown = durationProp.getFirstValue();
    if (!(d instanceof ICAL.Duration)) throw invalid('bad DURATION');
    endMs = startMs + d.toSeconds() * 1000;
  } else {
    endMs = allDay ? startMs + DAY_MS : startMs;
  }
  if (endMs < startMs) throw invalid('the event ends before it starts');

  const startWall = timeWall(dtstart);
  const endWall = allDay ? endMs : utcToWall(zone, endMs);

  const exdates: string[] = [];
  if (ve.getAllProperties('rrule').length > 1) throw new ResourceLimitError('more than one RRULE');
  if (ve.getAllProperties('exdate').length + ve.getAllProperties('rdate').length > MAX_DATE_LIST) throw new ResourceLimitError('too many EXDATE / RDATE values');
  for (const prop of ve.getAllProperties('exdate')) {
    for (const v of prop.getValues() as unknown[]) {
      if (!(v instanceof ICAL.Time)) throw invalid('bad EXDATE');
      if (allDay) exdates.push(wallString(timeWall(v), true));
      else if (v.isDate) exdates.push(wallString(timeWall(v) + (startWall % DAY_MS), false));
      else exdates.push(wallString(utcToWall(zone, wallToUtc(v.zone, timeWall(v))), false));
    }
  }

  const rruleValue: unknown = ve.getFirstPropertyValue('rrule');
  let rrule: string | null = null;
  if (rruleValue !== null && rruleValue !== undefined) {
    if (!(rruleValue instanceof ICAL.Recur) || !rruleValue.freq) throw invalid('bad RRULE');
    // A rule that fires every minute or second gives no useful calendar and costs seconds to expand.
    if (rruleValue.freq === 'SECONDLY' || rruleValue.freq === 'MINUTELY') throw new ResourceLimitError('RRULE frequencies below hourly are not supported');
    checkRule(rruleValue, dtstart);
    // ical.js refuses some combinations only when it starts expanding (BYYEARDAY with BYMONTH, BYWEEKNO with
    // BYMONTHDAY, ...): try the first instances now, so such a rule is refused here and not met by every range read.
    try {
      const it = new ICAL.RecurExpansion({ component: ve, dtstart });
      it.next();
      const second = it.next();
      // An open-ended rule that never repeats within the search limit would pay that search on every read.
      if (!second && rruleValue.count == null && rruleValue.until == null && !ve.hasProperty('rdate')) throw new ResourceLimitError('RRULE never repeats');
    } catch (e) {
      if (e instanceof ResourceLimitError) throw e;
      throw new ResourceLimitError(`bad RRULE: ${e instanceof Error ? e.message : 'cannot be expanded'}`);
    }
    if (rruleValue.count != null && rruleValue.count > MAX_RRULE_COUNT) throw new ResourceLimitError(`RRULE COUNT is limited to ${MAX_RRULE_COUNT}`);
    rrule = rruleValue.toString();
  }
  const hasRdate = ve.hasProperty('rdate');

  const recurrenceIdProp = ve.getFirstProperty('recurrence-id');
  const recurrenceId = recurrenceIdProp ? recurrenceKey(requireTime(recurrenceIdProp, 'RECURRENCE-ID')) : '';

  const text = (name: string): string => {
    const v: unknown = ve.getFirstPropertyValue(name);
    return typeof v === 'string' ? v : '';
  };
  const status = text('status').toUpperCase();
  const klass = text('class').toUpperCase();

  return {
    parsed: {
      uid,
      recurrenceId,
      title: text('summary'),
      description: text('description'),
      location: text('location'),
      start: wallString(startWall, allDay),
      end: wallString(endWall, allDay),
      allDay,
      timeZone: allDay ? 'floating' : zoneName(zone),
      rrule,
      exdates,
    },
    zone,
    startMs,
    endMs,
    cancelled: status === 'CANCELLED',
    isPrivate: klass === 'PRIVATE' || klass === 'CONFIDENTIAL',
    recurring: recurrenceId === '' && (rrule !== null || hasRdate),
    vevent: ve,
    dtstart,
  };
}

/**
 * Reads one calendar resource (an ICS file about one UID: a master and/or overridden instances).
 * Throws DashError('invalid') for anything that is not one. `toYear` widens the zone tables built from IANA data
 * so that recurrence can be expanded that far.
 */
export function readResource(ics: string, opts: { toYear?: number } = {}): Resource {
  const root = parseRoot(ics, opts.toYear);
  const vevents = root.getAllSubcomponents('vevent');
  if (vevents.length === 0) throw invalid('no VEVENT in the calendar data');
  if (vevents.length > MAX_RESOURCE_EVENTS) throw new ResourceLimitError(`a resource may hold at most ${MAX_RESOURCE_EVENTS} components`);
  const events: ResourceEvent[] = [];
  const seen = new Set<string>();
  try {
    for (const ve of vevents) {
      const ev = readEvent(ve);
      if (seen.has(ev.parsed.recurrenceId)) throw invalid('two components with the same UID and RECURRENCE-ID');
      seen.add(ev.parsed.recurrenceId);
      events.push(ev);
    }
  } catch (e) {
    if (e instanceof DashError) throw e;
    throw invalid(`malformed event: ${e instanceof Error ? e.message : 'error'}`);
  }
  const uid = events[0]!.parsed.uid;
  if (events.some((e) => e.parsed.uid !== uid)) throw invalid('one resource must hold exactly one UID');
  return { uid, events, root };
}

/** Master and overrides of one resource as plain data. Throws DashError('invalid'). */
export function fromVCalendar(ics: string): ParsedEvent[] {
  return readResource(ics).events.map((e) => e.parsed);
}

/**
 * A DATE or DATE-TIME property for a wall time. `tzid` is an IANA name (written as the TZID parameter, the file must
 * define the zone), `UTC` (written with `Z`) or `floating`.
 */
export function timeProperty(name: string, wall: number, allDay: boolean, tzid: string): ICAL.Property {
  const named = !allDay && tzid !== 'UTC' && tzid !== 'floating';
  const d = new Date(wall);
  // The zone's TZID parameter is written explicitly (a Time's own zone object is not enough for ical.js).
  const t = new ICAL.Time(
    {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: allDay ? 0 : d.getUTCHours(),
      minute: allDay ? 0 : d.getUTCMinutes(),
      second: allDay ? 0 : d.getUTCSeconds(),
      isDate: allDay,
    },
    !allDay && tzid === 'UTC' ? ICAL.Timezone.utcTimezone : ICAL.Timezone.localTimezone,
  );
  const prop = new ICAL.Property(name);
  prop.setValue(t);
  if (named) prop.setParameter('tzid', tzid);
  return prop;
}

/** A full VCALENDAR (VERSION, PRODID, VTIMEZONE when needed, one VEVENT). */
export function toVEvent(input: EventInput, uid: string, now: Date): string {
  const allDay = input.allDay;
  const tzid = input.timeZone;
  const named = !allDay && tzid !== 'UTC' && tzid !== 'floating';
  if (named && !isIanaZone(tzid)) throw invalid(`unknown time zone "${tzid}"`);
  if (!uid) throw invalid('missing uid');

  const startWall = parseWall(input.start, allDay);
  const endWall = parseWall(input.end, allDay);
  if (endWall < startWall) throw invalid('the event ends before it starts');
  const exWalls = (input.exdates ?? []).map((d) => parseWall(d, allDay));

  const vcal = new ICAL.Component('vcalendar');
  vcal.addPropertyWithValue('version', '2.0');
  vcal.addPropertyWithValue('prodid', '-//Home Dashboard//Calendar//EN');

  if (named) {
    const year = new Date(startWall).getUTCFullYear();
    // A series runs past year + 2: irregular zones (RDATE lists) must be written far enough, regular ones carry yearly RRULEs.
    const lastYear = input.rrule ? Math.max(year + 2, 2050) : year + 2;
    vcal.addSubcomponent(parseComponent(intlVTimezone(tzid, year - 2, lastYear, true)));
  }

  const timeProp = (name: string, wall: number): ICAL.Property => timeProperty(name, wall, allDay, tzid);

  const ve = new ICAL.Component('vevent');
  ve.addPropertyWithValue('uid', uid);
  ve.addPropertyWithValue('dtstamp', ICAL.Time.fromJSDate(now, true));
  ve.addProperty(timeProp('dtstart', startWall));
  ve.addProperty(timeProp('dtend', endWall));
  ve.addPropertyWithValue('summary', input.title);
  if (input.description) ve.addPropertyWithValue('description', input.description);
  if (input.location) ve.addPropertyWithValue('location', input.location);
  if (input.rrule) {
    let recur: ICAL.Recur;
    try {
      recur = ICAL.Recur.fromString(input.rrule.replace(/^RRULE:/i, ''));
    } catch {
      throw invalid(`bad RRULE "${input.rrule}"`);
    }
    if (!recur.freq) throw invalid(`bad RRULE "${input.rrule}"`);
    ve.addPropertyWithValue('rrule', recur);
  }
  for (const wall of exWalls) ve.addProperty(timeProp('exdate', wall));
  vcal.addSubcomponent(ve);
  return vcal.toString();
}


// ---------------------------------------------------------------------------------------------------------------
// Editing a stored resource (the event API's "this" / "future" scopes)

function masterOf(res: Resource): ResourceEvent {
  const master = res.events.find((e) => e.parsed.recurrenceId === '');
  if (!master || !master.recurring) throw invalid('not a recurring event');
  return master;
}

/** The recurrence key (RECURRENCE-ID form) of a series' first instance. */
export function firstKey(master: ResourceEvent): string {
  return recurrenceKey(master.dtstart);
}

/** Wall time, in the master's own zone, of an instance key. */
function keyWall(master: ResourceEvent, key: string): number {
  if (master.parsed.allDay) return parseWall(key, true);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(key)) throw invalid(`bad occurrence start "${key}"`);
  return utcToWall(master.zone, Date.parse(key));
}

function keyMs(key: string): number {
  return key.length === 10 ? Date.parse(`${key}T00:00:00Z`) : Date.parse(key);
}

function removeOverride(res: Resource, key: string): void {
  for (const ev of res.events) {
    if (ev.parsed.recurrenceId === key) res.root.removeSubcomponent(ev.vevent);
  }
}

/** Copies VTIMEZONEs of `from` that `to` does not have yet. */
function copyZones(from: ICAL.Component, to: ICAL.Component): void {
  for (const vtz of from.getAllSubcomponents('vtimezone')) {
    const tzid = vtz.getFirstPropertyValue('tzid');
    if (typeof tzid === 'string' && !to.getTimeZoneByID(tzid)) to.addSubcomponent(vtz);
  }
}

/** The resource with instance `key` replaced by a single (overridden) event built from `input`. */
export function withOverride(ics: string, key: string, input: EventInput, now: Date): string {
  const res = readResource(ics);
  const master = masterOf(res);
  const wall = keyWall(master, key);
  const built = parseRoot(toVEvent({ ...input, rrule: null, exdates: [] }, res.uid, now));
  const ve = built.getFirstSubcomponent('vevent');
  if (!ve) throw invalid('could not build the instance');
  ve.addProperty(timeProperty('recurrence-id', wall, master.parsed.allDay, master.parsed.timeZone));
  removeOverride(res, key);
  copyZones(built, res.root);
  res.root.addSubcomponent(ve);
  return res.root.toString();
}

/** The resource with instance `key` left out (EXDATE on the master; an override of it is removed). */
export function withExdate(ics: string, key: string): string {
  const res = readResource(ics);
  const master = masterOf(res);
  const wall = keyWall(master, key);
  removeOverride(res, key);
  master.vevent.addProperty(timeProperty('exdate', wall, master.parsed.allDay, master.parsed.timeZone));
  return res.root.toString();
}

/** The series ending before instance `key` (RRULE UNTIL; later overrides are removed). */
export function truncatedBefore(ics: string, key: string): string {
  const res = readResource(ics);
  const master = masterOf(res);
  keyWall(master, key); // validates the key
  const rule: unknown = master.vevent.getFirstPropertyValue('rrule');
  if (!(rule instanceof ICAL.Recur)) throw invalid('the series has no RRULE to end');
  const cut = keyMs(key);
  const recur = rule.clone();
  recur.count = null;
  if (master.parsed.allDay) {
    const d = new Date(cut - DAY_MS);
    recur.until = new ICAL.Time({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), isDate: true }, ICAL.Timezone.localTimezone);
  } else {
    recur.until = ICAL.Time.fromJSDate(new Date(cut - 1000), true);
  }
  master.vevent.updatePropertyWithValue('rrule', recur);
  for (const ev of res.events) {
    if (ev.parsed.recurrenceId !== '' && keyMs(ev.parsed.recurrenceId) >= cut) res.root.removeSubcomponent(ev.vevent);
  }
  return res.root.toString();
}

/** `next` (a one-VEVENT calendar for the same UID) carrying over the overridden instances of `ics`. */
export function withOverridesOf(ics: string, next: string): string {
  const old = readResource(ics);
  const root = parseRoot(next);
  copyZones(old.root, root);
  for (const ev of old.events) if (ev.parsed.recurrenceId !== '') root.addSubcomponent(ev.vevent);
  return root.toString();
}

/** Most events a subscription may hold. */
export const MAX_FEED_EVENTS = 5000;

/**
 * Splits a whole calendar feed into one VCALENDAR per UID (master and overrides together, with the VTIMEZONEs they
 * use). Throws DashError('invalid') when any part of it cannot be read, or it holds more than `MAX_FEED_EVENTS` events.
 * A resource that breaks a per-resource limit (`ResourceLimitError`) is left out and reported in `skipped`.
 */
export function splitFeed(ics: string, skipped?: Array<{ uid: string; reason: string }>): Array<{ uid: string; ics: string }> {
  const root = parseRoot(ics);
  const vevents = root.getAllSubcomponents('vevent');
  if (vevents.length > MAX_FEED_EVENTS) throw invalid(`the feed has more than ${MAX_FEED_EVENTS} events`);
  const groups = new Map<string, ICAL.Component[]>();
  for (const ve of vevents) {
    const uid = ve.getFirstPropertyValue('uid');
    if (typeof uid !== 'string' || uid === '') throw invalid('VEVENT without UID');
    const list = groups.get(uid) ?? [];
    list.push(ve);
    groups.set(uid, list);
  }
  const out: Array<{ uid: string; ics: string }> = [];
  for (const [uid, list] of groups) {
    const cal = new ICAL.Component('vcalendar');
    cal.addPropertyWithValue('version', '2.0');
    cal.addPropertyWithValue('prodid', '-//Home Dashboard//Calendar subscription//EN');
    const used = tzidsOf(new ICAL.Component(['vcalendar', [], list.map((v) => v.toJSON() as [string, unknown[], unknown[]])]));
    for (const tzid of used) {
      const vtz = root.getAllSubcomponents('vtimezone').find((z) => z.getFirstPropertyValue('tzid') === tzid);
      if (vtz) cal.addSubcomponent(new ICAL.Component(vtz.toJSON() as [string, unknown[], unknown[]]));
    }
    for (const ve of list) cal.addSubcomponent(new ICAL.Component(ve.toJSON() as [string, unknown[], unknown[]]));
    const text = cal.toString();
    try {
      readResource(text); // every resource must be readable, or nothing is imported
    } catch (e) {
      // One resource over a per-resource limit must not freeze the whole subscription: leave that UID out.
      if (e instanceof ResourceLimitError) {
        skipped?.push({ uid, reason: e.message });
        continue;
      }
      throw e;
    }
    out.push({ uid, ics: text });
  }
  return out;
}
