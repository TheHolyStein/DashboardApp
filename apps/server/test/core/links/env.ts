// Harness for the link tests: a real bus, in-memory link settings/state, recorded notifications.
import { vi } from 'vitest';
import type { EventName, EventPayload, Notification } from '@dash/contract';
import { createBus } from '../../../src/core/bus.ts';
import type { Link, LinkDeps } from '../../../src/core/links/registry.ts';
import { registerLinks } from '../../../src/core/links/registry.ts';
import { silentLogger } from '../module-env.ts';

export const flush = (): Promise<void> => new Promise((r) => setImmediate(r));

export interface ModState { enabled: boolean; failed?: string; setupRan: boolean }

export function linkEnv(links: Link[], mods: Record<string, Partial<ModState> | false> = {}, at = '2026-11-12T10:00:00.000Z', shared: { state?: Map<string, unknown>; settings?: Map<string, { enabled?: boolean; options?: unknown }> } = {}) {
  const logger = { ...silentLogger, warn: vi.fn(), error: vi.fn() };
  const bus = createBus({ manifests: () => undefined, logger });
  const clock = { now: new Date(at) };
  const published: Array<{ name: EventName; payload: unknown }> = [];
  const real = bus.publish.bind(bus);
  bus.publish = (from, name, payload) => {
    if (from === 'core') published.push({ name, payload });
    real(from, name, payload);
  };
  const notes: Notification[] = [];
  const settings = shared.settings ?? new Map<string, { enabled?: boolean; options?: unknown }>();
  const state = shared.state ?? new Map<string, unknown>();
  const modules: Record<string, ModState> = {};
  for (const [id, m] of Object.entries(mods)) if (m !== false) modules[id] = { enabled: true, setupRan: true, ...m };
  const deps: LinkDeps = {
    now: () => clock.now,
    logger,
    modules: () => Object.entries(modules).map(([id, m]) => ({ id, ...m })),
    notify: (n) => void notes.push(n),
    admins: () => ['admin1'],
    settings: {
      get: (id) => settings.get(id) ?? {},
      set: (id, patch) => void settings.set(id, { ...settings.get(id), ...patch }),
    },
    state: {
      get: <T>(id: string, k: string) => state.get(`${id}\u0000${k}`) as T | undefined,
      set: (id, k, v) => void state.set(`${id}\u0000${k}`, v),
    },
  };
  const registry = registerLinks(bus, links, deps);
  /** Publishes as a module would (from `core`, which every link test may do) and lets subscribers run. */
  const emit = async <E extends EventName>(name: E, payload: EventPayload<E>): Promise<void> => {
    const before = published.length;
    bus.publish('core', name, payload);
    published.splice(before, 1); // the test's own event is not a link's output
    await flush();
    await flush();
  };
  return { bus, registry, emit, notes, modules, published, clock, logger, settings, deps, state };
}
