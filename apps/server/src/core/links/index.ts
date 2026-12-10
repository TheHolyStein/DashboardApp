// Built-in links between modules (plan 08, feature X): settings live in `kv` under the module id `core-links`.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DashError } from '@dash/contract';
import { parseWith, secured } from '../csrf.js';
import type { CoreFeature, FeatureDeps } from '../features.js';
import { airNotifyLink } from './air-notify.js';
import { airWledLink } from './air-wled.js';
import { calendarWledLink } from './calendar-wled.js';
import { choresCalendarLink } from './chores-calendar.js';
import { deviceOfflineNotifyLink } from './device-offline-notify.js';
import { focusWledLink } from './focus-wled.js';
import { moonCalendarLink } from './moon-calendar.js';
import { offlineQuietLink } from './offline-quiet.js';
import { outdoorWeatherLink } from './outdoor-weather.js';
import { registerLinks, type Link, type LinkDeps } from './registry.js';
import { sunThemeLink } from './sun-theme.js';
import { timerWledLink } from './timer-wled.js';

export const LINKS_KV_MODULE = 'core-links';

const UpdateBody = z.object({ id: z.string().min(1).max(64), enabled: z.boolean().optional(), options: z.unknown().optional() }).strict();

/** Every built-in link; each one lives in its own file. */
export function allLinks(deps: FeatureDeps): Link[] {
  return [
    sunThemeLink(deps),
    calendarWledLink,
    outdoorWeatherLink,
    timerWledLink,
    focusWledLink,
    airWledLink,
    airNotifyLink,
    offlineQuietLink(deps),
    deviceOfflineNotifyLink(deps),
    moonCalendarLink(deps),
    choresCalendarLink(deps),
  ];
}

/** Synchronous kv access under `core-links` (events must see the settings without awaiting). */
function kvOf(deps: FeatureDeps): { read<T>(key: string): T | undefined; write(key: string, value: unknown): void } {
  const get = deps.db.prepare('SELECT value FROM kv WHERE module_id = ? AND key = ?').pluck();
  const set = deps.db.prepare(
    `INSERT INTO kv (module_id, key, value) VALUES (?, ?, ?)
     ON CONFLICT (module_id, key) DO UPDATE SET value = excluded.value`,
  );
  return {
    read: <T>(key: string): T | undefined => {
      const raw = get.get(LINKS_KV_MODULE, key) as string | undefined;
      if (raw === undefined) return undefined;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return undefined;
      }
    },
    write: (key, value) => void set.run(LINKS_KV_MODULE, key, JSON.stringify(value)),
  };
}

export function createLinksFeature(deps: FeatureDeps, links: Link[] = allLinks(deps)): CoreFeature {
  const kv = kvOf(deps);
  type Settings = { enabled?: boolean; options?: unknown };
  const linkDeps: LinkDeps = {
    now: deps.now,
    logger: deps.logger,
    modules: () => deps.modules.map((m) => ({ id: m.id, enabled: m.enabled, failed: m.failed, setupRan: m.setupRan })),
    notify: (n) => deps.notifications.notify('core', n),
    admins: () => deps.auth.listUsers().filter((u) => u.role === 'admin').map((u) => u.id),
    settings: {
      get: (id) => kv.read<Settings>(`link.${id}`) ?? {},
      set: (id, patch) => kv.write(`link.${id}`, { ...(kv.read<Settings>(`link.${id}`) ?? {}), ...patch }),
    },
    state: {
      get: <T>(id: string, key: string) => kv.read<Record<string, unknown>>(`state.${id}`)?.[key] as T | undefined,
      set: (id, key, value) => kv.write(`state.${id}`, { ...(kv.read<Record<string, unknown>>(`state.${id}`) ?? {}), [key]: value }),
    },
  };
  // Subscribed here, not in `start`: events published while the server boots reach the links.
  const registry = registerLinks(deps.bus, links, linkDeps);
  deps.onModulesChanged?.(() => registry.modulesChanged());

  return {
    routes(app: FastifyInstance) {
      const admin = (role: string): void => {
        if (role !== 'admin') throw new DashError('forbidden', 'Administrator access required');
      };
      secured(app, deps.auth, 'GET', '/api/admin/links', (user) => {
        admin(user.role);
        return registry.list();
      });
      secured(app, deps.auth, 'PUT', '/api/admin/links', (user, req) => {
        admin(user.role);
        const body = parseWith(UpdateBody, req.body);
        const result = registry.update(body.id, {
          ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
          ...(body.options !== undefined ? { options: body.options } : {}),
        });
        deps.audit({
          userId: user.id,
          action: 'admin.links.update',
          detail: { linkId: body.id, ...(body.enabled !== undefined ? { enabled: body.enabled } : {}), ...(body.options !== undefined ? { options: true } : {}) },
          ip: req.ip,
        });
        return result;
      });
    },
    start() {
      void registry.start();
    },
  };
}
