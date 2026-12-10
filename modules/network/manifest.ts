import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Hosts the manifest allows for latency probes (outbound rules are static; probeTargets outside this list are ignored). */
export const PROBE_HOSTS = ['1.1.1.1', '9.9.9.9'] as const;

/** A dotted-quad IPv4 address in RFC 1918 space (10/8, 172.16/12, 192.168/16): the only gateways the module opens sockets to. */
export function isPrivateIPv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number) as [number, number, number, number];
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

const lanHost = z.string().trim().min(1).max(253);

/**
 * Module-wide (admin) config. `lanHosts` is what `host.http` `lanDevice` allows; it is derived from `router.host` on parse.
 */
export const config = z
  .object({
  gateway: z
    .string()
    .trim()
    .max(64)
    .refine((v) => v === '' || isPrivateIPv4(v), 'Enter a private IPv4 address (10.x, 172.16-31.x or 192.168.x) or leave empty')
    .default('')
    .meta({ label: 'Gateway (empty = auto-detect)' }),
  probeTargets: z.array(z.string().trim().min(1).max(64)).max(4).default([...PROBE_HOSTS]).meta({ label: 'Probe targets' }),
  dnsName: z.string().trim().min(1).max(253).default('example.com').meta({ label: 'DNS test name' }),
  speedtest: z
    .object({ enabled: z.boolean().default(false), maxMb: z.number().min(1).max(1000).default(25) })
    .default({ enabled: false, maxMb: 25 })
    .meta({ label: 'Speed test' }),
  knownDevices: z
    .array(z.object({ mac: z.string().max(17), name: z.string().trim().max(60), icon: z.string().max(40) }))
    .max(500)
    .default([])
    .meta({ label: 'Known devices' }),
  alertUnknown: z.boolean().default(true).meta({ label: 'Alert on unknown devices' }),
  router: z
    .object({ kind: z.enum(['none', 'fritzbox']).default('none'), host: z.string().trim().max(253).default('') })
    .default({ kind: 'none', host: '' })
    .meta({ label: 'Router' }),
  lanHosts: z.array(lanHost).max(8).default([]),
}).check(z.overwrite((c) => ({ ...c, lanHosts: c.router.kind !== 'none' && c.router.host ? [c.router.host] : [] })));
export type Config = z.infer<typeof config>;

export type Snapshot = {
  online: boolean;
  since: string;
  latencyMs: number | null;
  lossPct: number;
  /** Mbit/s from the default-route interface counters; null until two readings exist. */
  down: number | null;
  up: number | null;
  /** Latency, last 30 min, at most 60 points: [epoch ms, ms]. */
  spark: Array<[number, number]>;
  devices: { known: number; unknown: number };
};

export const SERIES = ['latency', 'loss', 'dns', 'rx', 'tx', 'gateway', 'speed_down'] as const;
export type SeriesName = (typeof SERIES)[number];

export type HistoryPoint = [t: number, v: number];
export type HistoryResponse = { series: SeriesName; from: number; to: number; points: HistoryPoint[] };
export type Outage = { start: string; end: string | null };
export type DeviceView = {
  mac: string;
  ip: string;
  vendor: string | null;
  firstSeen: string;
  lastSeen: string;
  random: boolean;
  known: boolean;
  name: string | null;
  icon: string | null;
};
export type DevicesResponse = { available: boolean; devices: DeviceView[] };

export default defineManifest({
  id: 'network',
  name: 'Network',
  description: 'Internet connectivity, latency, throughput and the devices on your home network.',
  version: '0.1.0',
  icon: 'network',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 4, h: 2 }, min: { w: 2, h: 1 }, max: { w: 8, h: 6 } },
  settings: z.object({}),
  config,
  levels: ['view', 'edit'],
  jobs: [
    { name: 'probe', intervalSec: 10, mode: 'always', per: 'module' },
    { name: 'devices', intervalSec: 300, mode: 'always', per: 'module' },
    { name: 'speedtest', intervalSec: 21600, mode: 'always', per: 'module', timeoutSec: 60 },
    { name: 'compact', intervalSec: 3600, mode: 'always', per: 'module' },
  ],
  publishes: ['net.connectivity.changed', 'net.device.unknown'],
  subscribes: [],
  outbound: [
    { kind: 'host', host: '1.1.1.1' },
    { kind: 'host', host: '9.9.9.9' },
    { kind: 'host', host: 'speed.cloudflare.com' },
    { kind: 'lanDevice' },
  ],
});
