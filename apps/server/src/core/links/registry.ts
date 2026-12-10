// Built-in links between modules: small core-owned reactions to bus events ("event A from module X does Y in
// module Z"). A link is active only while the admin has it on and every module it needs is installed and
// enabled; the check runs per event, so toggling a module takes effect at once. Links publish as `core`.
import { z } from 'zod';
import { DashError, type EventName, type EventPayload, type ModuleId, type Notification, type UserId } from '@dash/contract';
import type { Bus, LoggerLike } from '../modules/deps.js';

/** A module id, or an array of them meaning "any one of these". */
export type LinkNeed = ModuleId | ModuleId[];

export interface LinkContext {
  publish<E extends EventName>(name: E, payload: EventPayload<E>): void;
  /** Delivered as the `core` source: reaches exactly `userIds`, everyone when absent. */
  notify(n: Notification): void;
  /** The link's validated options (defaults applied); `{}` for a link without options. */
  options: unknown;
  /** Small persistent state of this link (survives restarts). */
  state: { get<T>(k: string): T | undefined; set(k: string, v: unknown): void };
  now(): Date;
}

export interface Link {
  id: string;
  name: string;
  description: string;
  needs: LinkNeed[];
  defaultOn: boolean;
  options?: z.ZodObject;
  on: { [E in EventName]?: (payload: EventPayload<E>, ctx: LinkContext) => void | Promise<void> };
  /** Runs once when the server starts, for every link (`active`: on and all needed modules present). */
  start?(ctx: LinkContext, active: boolean): void | Promise<void>;
  /** Runs after an admin changed the link's switch or options (also when it was switched off). */
  changed?(ctx: LinkContext, active: boolean): void | Promise<void>;
}

export interface ModuleView { id: ModuleId; enabled: boolean; failed?: string | undefined; setupRan: boolean }

export interface LinkDeps {
  now(): Date;
  logger: LoggerLike;
  modules(): ModuleView[];
  notify(n: Notification): void;
  admins(): UserId[];
  /** Admin settings of a link (stored in `kv` under the module id `core-links`). */
  settings: {
    get(id: string): { enabled?: boolean; options?: unknown };
    set(id: string, patch: { enabled?: boolean; options?: unknown }): void;
  };
  state: { get<T>(id: string, key: string): T | undefined; set(id: string, key: string, value: unknown): void };
}

/** A generated-form field, in the shape the web's `FieldSpec` understands (options are flat). */
export type LinkField = { key: string; label: string; required: boolean; default?: unknown } & (
  | { kind: 'string' }
  | { kind: 'number'; min?: number; max?: number }
  | { kind: 'boolean' }
);

export interface LinkStatus {
  id: string;
  name: string;
  description: string;
  needs: string[];
  enabled: boolean;
  /** Every needed module is installed and enabled (and the link has not been shut off after errors). */
  available: boolean;
  missing: string[];
  /** Shut off until restart after repeated errors. */
  tripped: boolean;
  fields: LinkField[];
  values: Record<string, unknown>;
}

export interface LinkRegistry {
  list(): LinkStatus[];
  /** Throws `not_found` for an unknown id and `invalid` for options that do not match the schema. */
  update(id: string, patch: { enabled?: boolean; options?: unknown }): LinkStatus;
  /** Runs the `start` hooks. */
  start(): Promise<void>;
  /** A module was enabled, disabled or removed: runs `changed` for the links whose availability flipped. */
  modulesChanged(): void;
}

export const MAX_CONSECUTIVE_ERRORS = 5;

const MODULE_VIEW_OK = (m: ModuleView | undefined): boolean => m !== undefined && m.enabled && m.failed === undefined && m.setupRan;
const needText = (n: LinkNeed): string => (typeof n === 'string' ? n : n.join(' or '));

function humanize(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
}

interface Def {
  type: string;
  innerType?: z.ZodType;
  defaultValue?: unknown;
}

/** Flat option schemas only (string, number, boolean, each optionally with a default). */
function fieldsOf(schema: z.ZodObject | undefined): LinkField[] {
  if (!schema) return [];
  const out: LinkField[] = [];
  const shape: Record<string, z.ZodType> = schema.shape;
  for (const [key, field] of Object.entries(shape)) {
    let inner = field;
    let required = true;
    let dflt: unknown;
    for (;;) {
      const def = inner._zod.def as Def;
      if (def.type === 'default') {
        required = false;
        dflt = def.defaultValue;
      } else if (def.type === 'optional') required = false;
      else if (def.type !== 'nullable') break;
      if (!def.innerType) break;
      inner = def.innerType;
    }
    const base = { key, label: humanize(key), required, ...(dflt !== undefined ? { default: dflt } : {}) };
    const type = (inner._zod.def as Def).type;
    if (type === 'number') {
      const { minValue, maxValue } = inner as z.ZodNumber;
      out.push({ ...base, kind: 'number', ...(minValue != null && Number.isFinite(minValue) ? { min: minValue } : {}), ...(maxValue != null && Number.isFinite(maxValue) ? { max: maxValue } : {}) });
    } else if (type === 'boolean') out.push({ ...base, kind: 'boolean' });
    else out.push({ ...base, kind: 'string' });
  }
  return out;
}

export function registerLinks(bus: Bus, links: Link[], deps: LinkDeps): LinkRegistry {
  const log = deps.logger;
  const errors = new Map<string, number>();
  const tripped = new Set<string>();
  const byId = new Map(links.map((l) => [l.id, l] as const));

  const enabledOf = (l: Link): boolean => deps.settings.get(l.id).enabled ?? l.defaultOn;
  const missingOf = (l: Link): string[] => {
    const mods = deps.modules();
    const ok = (id: string): boolean => MODULE_VIEW_OK(mods.find((m) => m.id === id));
    return l.needs.filter((n) => !(typeof n === 'string' ? ok(n) : n.some(ok))).map(needText);
  };
  const active = (l: Link): boolean => enabledOf(l) && !tripped.has(l.id) && missingOf(l).length === 0;

  /** Stored options when valid, else the defaults. */
  function optionsOf(l: Link): Record<string, unknown> {
    if (!l.options) return {};
    const stored = deps.settings.get(l.id).options;
    const parsed = l.options.safeParse(stored ?? {});
    if (parsed.success) return parsed.data;
    const fallback = l.options.safeParse({});
    return fallback.success ? (fallback.data) : {};
  }

  const ctxOf = (l: Link): LinkContext => ({
    publish: (name, payload) => bus.publish('core', name, payload),
    notify: (n) => deps.notify(n),
    options: optionsOf(l),
    state: { get: (k) => deps.state.get(l.id, k), set: (k, v) => deps.state.set(l.id, k, v) },
    now: () => deps.now(),
  });

  function failed(l: Link, what: string, err: unknown): void {
    log.error({ link: l.id, on: what, err: err instanceof Error ? err.message : String(err) }, 'link failed');
    const n = (errors.get(l.id) ?? 0) + 1;
    errors.set(l.id, n);
    if (n < MAX_CONSECUTIVE_ERRORS || tripped.has(l.id)) return;
    tripped.add(l.id);
    log.error({ link: l.id }, 'link disabled until restart after repeated errors');
    const admins = deps.admins();
    if (admins.length === 0) return;
    deps.notify({
      level: 'warn',
      title: `Link "${l.name}" was switched off after repeated errors`,
      titleKey: 'links.tripped',
      vars: { name: l.name },
      userIds: admins,
      dedupeKey: `links.tripped.${l.id}`,
      url: '/settings/links',
    });
  }

  /** What each link's `changed` hook last heard, so only flips are reported. */
  const lastActive = new Map<string, boolean>();
  const announce = (l: Link): void => {
    const on = active(l);
    lastActive.set(l.id, on);
    if (!l.changed) return;
    Promise.resolve()
      .then(() => l.changed?.(ctxOf(l), on))
      .catch((err: unknown) => failed(l, 'changed', err));
  };
  for (const l of links) lastActive.set(l.id, active(l));

  for (const l of links) {
    for (const [name, handler] of Object.entries(l.on)) {
      if (!handler) continue;
      // Subscribed now (not at start): events published while the server boots must not be lost.
      bus.subscribe('core', name as EventName, async (payload) => {
        if (!active(l)) return;
        try {
          await (handler as (p: unknown, c: LinkContext) => void | Promise<void>)(payload, ctxOf(l));
          errors.set(l.id, 0);
        } catch (err) {
          failed(l, name, err);
        }
      });
    }
  }

  function status(l: Link): LinkStatus {
    const missing = missingOf(l);
    return {
      id: l.id,
      name: l.name,
      description: l.description,
      needs: l.needs.map(needText),
      enabled: enabledOf(l),
      available: missing.length === 0 && !tripped.has(l.id),
      missing,
      tripped: tripped.has(l.id),
      fields: fieldsOf(l.options),
      values: optionsOf(l),
    };
  }

  return {
    list: () => links.map(status),
    update(id, patch) {
      const l = byId.get(id);
      if (!l) throw new DashError('not_found', 'Link not found');
      const next: { enabled?: boolean; options?: unknown } = {};
      if (patch.enabled !== undefined) next.enabled = patch.enabled;
      if (patch.options !== undefined) {
        if (!l.options) throw new DashError('invalid', 'Invalid options: this link has none');
        const parsed = l.options.strict().safeParse(patch.options);
        if (!parsed.success) throw new DashError('invalid', 'Invalid options', { in: 'body', issues: parsed.error.issues });
        next.options = parsed.data;
      }
      deps.settings.set(id, next);
      announce(l);
      return status(l);
    },
    modulesChanged() {
      for (const l of links) if (lastActive.get(l.id) !== active(l)) announce(l);
    },
    async start() {
      for (const l of links) {
        lastActive.set(l.id, active(l));
        if (!l.start) continue;
        try {
          await l.start(ctxOf(l), active(l));
        } catch (err) {
          failed(l, 'start', err);
        }
      }
    },
  };
}
