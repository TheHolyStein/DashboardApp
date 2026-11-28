import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

const target = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'lowercase letters, digits and dashes')
    .meta({ label: 'Id' }),
  name: z.string().trim().min(1).max(60).meta({ label: 'Name' }),
  url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => {
      try {
        const u = new URL(v);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    }, 'must be an http(s) URL')
    .meta({ label: 'URL' }),
  kind: z.enum(['lan', 'public']).default('public').meta({ label: 'Kind' }),
  icon: z.string().trim().max(40).default('server').meta({ label: 'Icon' }),
  /** The HTTP status that counts as up. 0 = any status below 500. */
  expectStatus: z
    .number()
    .int()
    .refine((n) => n === 0 || (n >= 100 && n <= 599), '0 or 100-599')
    .default(200)
    .meta({ label: 'Expected status (0 = any below 500)' }),
  alert: z.boolean().default(false).meta({ label: 'Alert' }),
});
export type Target = z.infer<typeof target>;

/** The `host` (with a non-default port) of every LAN target: the allow-list `host.http` `lanDevice` reads. */
export function lanHostsOfTargets(targets: ReadonlyArray<Pick<Target, 'url' | 'kind'>>): string[] {
  const hosts = new Set<string>();
  for (const t of targets) {
    if (t.kind !== 'lan') continue;
    try {
      hosts.add(new URL(t.url).host);
    } catch {
      // the url refinement rejects these on save
    }
  }
  return [...hosts];
}

/**
 * Module-wide (admin) config. `lanHosts` is derived from the `lan` targets on every save (`overwrite` keeps the schema a
 * z.object), so the host's `lanDevice` rule lets exactly those addresses through.
 */
export const config = z
  .object({
    targets: z.array(target).max(30).default([]).meta({ label: 'Targets' }),
    lanHosts: z.array(z.string()).max(30).default([]).meta({ label: 'LAN hosts (derived)' }),
  })
  .refine((c) => new Set(c.targets.map((t) => t.id)).size === c.targets.length, { message: 'target ids must be unique', path: ['targets'] })
  .overwrite((c) => ({ ...c, lanHosts: lanHostsOfTargets(c.targets) }));
export type Config = z.infer<typeof config>;

/** Per-instance settings. Empty `targetIds` = all targets. */
export const settings = z.object({
  targetIds: z.array(z.string()).max(30).default([]).meta({ label: 'Targets to show (empty = all)' }),
});
export type Settings = z.infer<typeof settings>;

export type Snapshot = {
  targets: Array<{ id: string; name: string; icon: string; up: boolean | null; ms: number | null; since: string | null }>;
};

/** Body of `GET /detail?id`. Uptime is a percentage 0-100 (two decimals), null without samples. */
export type DetailData = {
  id: string;
  name: string;
  kind: 'lan' | 'public';
  up: boolean | null;
  ms: number | null;
  since: string | null;
  uptime: { h24: number | null; d30: number | null };
};

/** Body of `GET /history`: `[epoch ms, value]`, at most 600 points. */
export type HistoryData = { series: string; points: Array<[number, number]> };

export default defineManifest({
  id: 'pings',
  name: 'Pings',
  description: 'Is it up? Checks your services and devices every minute and tells you when one goes down.',
  version: '0.1.0',
  icon: 'network',
  scope: 'shared',
  multiInstance: true,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 6 } },
  settings,
  config,
  levels: ['view'],
  jobs: [
    { name: 'check', intervalSec: 60, mode: 'always', per: 'module' },
    { name: 'compact', intervalSec: 3600, mode: 'always', per: 'module' },
  ],
  publishes: ['device.offline'],
  subscribes: [],
  outbound: [{ kind: 'lanDevice' }, { kind: 'publicUrl' }],
});
