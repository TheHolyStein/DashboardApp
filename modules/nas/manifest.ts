import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const settings = z.object({});

/**
 * Module-wide (admin) config. The device address is `address`; `lanHosts` (what `host.http` with `rule: 'lanDevice'`
 * reaches) is derived from it on parse and hidden in the admin form, so the two can never drift apart.
 * Secrets (`password` for DSM, `community` for SNMP) are never in this config; they live in `host.secrets`.
 */
const HOST_NAME = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;

export const config = z
  .object({
  adapter: z.enum(['dsm', 'snmp']).default('dsm').meta({ label: 'Adapter' }),
  address: z
    .string()
    .trim()
    .max(253)
    .regex(HOST_NAME, 'Enter an IP address or host name')
    .or(z.literal(''))
    .default('')
    .meta({ label: 'NAS address', help: 'IP address or host name of the NAS' }),
  lanHosts: z.array(z.string()).max(1).default([]),
  port: z.number().int().min(1).max(65535).default(5001).meta({ label: 'Port' }),
  https: z.boolean().default(true).meta({ label: 'Use HTTPS' }),
  allowSelfSigned: z
    .boolean()
    .default(false)
    .meta({ label: 'Self-signed certificate', help: 'Not supported yet: needs certificate pinning in the host' }),
  account: z.string().trim().max(64).default('').meta({ label: 'Read-only account' }),
  createTodoOnFailure: z.boolean().default(true).meta({ label: 'Create a to-do when a disk fails' }),
  })
  .check(z.overwrite((c) => ({ ...c, lanHosts: c.address ? [c.address] : [] })));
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
