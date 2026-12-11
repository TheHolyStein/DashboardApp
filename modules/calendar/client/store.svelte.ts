// Client state of the detail view: calendars, the loaded range of occurrences, and the writes.
import { DashError, type ModuleApi } from '@dash/contract';
import type { OccurrenceDto } from '../server/dto.js';
import type { EventInput } from '../server/ical.js';
import type { CalendarDto } from '../server/index.js';
import type { Dated } from './format.js';

export type { CalendarDto, OccurrenceDto, EventInput };
/** An occurrence on the wire; `creatorId` is who added the event (the list route sends it). */
export type WireOccurrence = OccurrenceDto & { creatorId?: string | null };
export type Scope = 'all' | 'this' | 'future';

/** The current event the server sent with a 409, or null when the error is not a conflict. */
export function conflictOf(err: unknown): { etag: string; event: unknown } | null {
  if (!(err instanceof DashError) || err.code !== 'conflict') return null;
  const d = err.details as { etag?: unknown; event?: unknown } | undefined;
  return typeof d?.etag === 'string' ? { etag: d.etag, event: d.event ?? null } : null;
}

type Target = Pick<OccurrenceDto, 'uid' | 'calendarId' | 'etag' | 'recurrenceId'>;

/** The fields naming which event, at which etag, and which part of its series a write applies to. */
function targetFields(o: Target, scope: Scope, etag: string): Record<string, string> {
  return {
    calendarId: o.calendarId,
    etag,
    scope,
    ...(scope !== 'all' && o.recurrenceId ? { occurrenceStart: o.recurrenceId } : {}),
  };
}

export class CalendarStore {
  calendars = $state.raw<CalendarDto[]>([]);
  events = $state.raw<WireOccurrence[]>([]);
  /** Todos, meals … of the other modules and the providers that did not answer (page only). */
  dated = $state.raw<Dated[]>([]);
  datedFailed = $state.raw<string[]>([]);
  #datedSeq = 0;
  #datedRange: { from: string; to: string } | null = null;
  loaded = $state(false);
  failed = $state(false);
  #seq = 0;
  #range: { from: string; to: string } | null = null;
  readonly #api: ModuleApi;

  constructor(api: ModuleApi) {
    this.#api = api;
  }

  async loadCalendars(): Promise<void> {
    try {
      const res = await this.#api.get<{ calendars: CalendarDto[] }>('/calendars');
      this.calendars = res.calendars;
    } catch {
      this.failed = true;
    }
  }

  /** Loads the occurrences of `[from, to)`; an answer to an older request than the latest is dropped. */
  async load(from: string, to: string): Promise<void> {
    this.#range = { from, to };
    const seq = ++this.#seq;
    try {
      const res = await this.#api.get<{ events: WireOccurrence[] }>('/events', { from, to });
      if (seq !== this.#seq) return;
      this.events = res.events;
      this.loaded = true;
      this.failed = false;
    } catch {
      if (seq === this.#seq) this.failed = true;
    }
  }

  /** Loads the dated items of `[from, to)`; an older answer than the latest is dropped. */
  async loadDated(from: string, to: string): Promise<void> {
    this.#datedRange = { from, to };
    const seq = ++this.#datedSeq;
    try {
      const res = await this.#api.get<{ items: Dated[]; failed: string[] }>('/dated', { from, to });
      if (seq !== this.#datedSeq) return;
      this.dated = res.items;
      this.datedFailed = res.failed;
    } catch {
      if (seq === this.#datedSeq) this.datedFailed = [''];
    }
  }

  reloadDated(): Promise<void> {
    return this.#datedRange ? this.loadDated(this.#datedRange.from, this.#datedRange.to) : Promise.resolve();
  }

  /** Shows a todo ticked right away, before the reload confirms it. */
  setDone(id: string, done: boolean): void {
    this.dated = this.dated.map((i) => (i.id === id ? { ...i, done } : i));
  }

  reload(): Promise<void> {
    return this.#range ? this.load(this.#range.from, this.#range.to) : Promise.resolve();
  }

  async create(body: EventInput & { calendarId: string }): Promise<void> {
    await this.#api.post('/events', body);
    await this.reload();
  }

  async update(o: Target, input: EventInput, scope: Scope, etag: string = o.etag): Promise<void> {
    await this.#api.put(`/events/${encodeURIComponent(o.uid)}`, { ...input, ...targetFields(o, scope, etag) });
    await this.reload();
  }

  async remove(o: Target, scope: Scope, etag: string = o.etag): Promise<void> {
    await this.#api.post(`/events/${encodeURIComponent(o.uid)}/delete`, targetFields(o, scope, etag));
    await this.reload();
  }
}

/** The editable input of an occurrence (series fields for the whole series). */
export function inputOf(o: OccurrenceDto): EventInput {
  return {
    title: o.title,
    description: o.description,
    location: o.location,
    start: o.start,
    end: o.end,
    allDay: o.allDay,
    timeZone: o.timeZone,
    rrule: o.rrule,
  };
}

/**
 * The input for a whole-series write made from one instance: the instance's changes of start and end are applied to
 * the series' first instance (so moving Tuesday's stand-up by an hour moves the series, not its first date).
 */
export function seriesInput(o: OccurrenceDto, input: EventInput, shift: (wall: string, minutes: number) => string, diff: (a: string, b: string) => number): EventInput {
  if (!o.recurrenceId || input.allDay !== o.allDay) return input;
  return {
    ...input,
    start: shift(o.seriesStart, diff(o.start, input.start)),
    end: shift(o.seriesEnd, diff(o.end, input.end)),
  };
}

/** What the shell gives a full page; Detail takes it to also show other modules' items and authors. */
export interface PageExtras {
  users: ReadonlyArray<{ id: string; name: string }>;
  me: string;
  /** Changes when the server says dated items changed. */
  rev: number;
  navigate: (params: Record<string, string>) => void;
  call: (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) => Promise<unknown>;
}
