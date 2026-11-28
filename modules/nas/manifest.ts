import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const settings = z.object({});

/**
 * Module-wide (admin) config. The device address is `lanHosts[0]`: `host.http` with `rule: 'lanDevice'` only reaches
 * addresses listed under that key, so keeping the one address there means the two can never drift apart.
 * Secrets (`password` for DSM, `community` for SNMP) are never in this config; they live in `host.secrets`.
 */
export const config = z.object({
  adapter: z.enum(['dsm', 'snmp']).default('dsm').meta({ label: 'Adapter' }),
  lanHosts: z
    .array(z.string().trim().min(1).max(253))
    .max(1)
    .default([])
    .meta({ label: 'NAS address', help: 'IP address or host name of the NAS (one entry)' }),
  port: z.number().int().min(1).max(65535).default(5001).meta({ label: 'Port' }),
  https: z.boolean().default(true).meta({ label: 'Use HTTPS' }),
  allowSelfSigned: z
    .boolean()
    .default(false)
    .meta({ label: 'Self-signed certificate', help: 'Not supported yet: needs certificate pinning in the host' }),
  account: z.string().trim().max(64).default('').meta({ label: 'Read-only account' }),
  createTodoOnFailure: z.boolean().default(true).meta({ label: 'Create a to-do when a disk fails' }),
});
export type Config = z.infer<typeof config>;

export default defineManifest({
  id: 'nas',
  name: 'NAS',
  description: 'Storage health, usage and disk status of the home NAS.',
  version: '0.1.0',
  icon: 'nas',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 6 } },
  settings,
  config,
  levels: ['view'],
  jobs: [
    { name: 'health', intervalSec: 300, mode: 'always', per: 'module' },
    { name: 'usage', intervalSec: 900, mode: 'always', per: 'module' },
    { name: 'compact', intervalSec: 3600, mode: 'always', per: 'module' },
  ],
  publishes: ['nas.health.changed', 'todo.create.request', 'device.offline'],
  subscribes: [],
  outbound: [{ kind: 'lanDevice' }],
  secrets: [
    { name: 'password', label: 'DSM password' },
    { name: 'community', label: 'SNMP community' },
  ],
});
