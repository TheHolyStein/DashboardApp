import type { HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';
import { config as configSchema, type Config } from '../manifest.js';

/** The stored admin config, or the defaults when it is missing or invalid. */
export async function readConfig(host: HostServices, signal: AbortSignal): Promise<Config> {
  const raw = await abortable(signal, host.config<unknown>());
  const parsed = configSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : configSchema.parse({});
}

/**
 * Addresses `host.http` `lanDevice` may reach: the server core reads `lanHosts` only, so the router host has to be in it.
 * The settings UI writes both; this is the union the module itself trusts and the list to save when `router.host` changes.
 */
export function lanHostsFor(config: Config): string[] {
  const out = new Set(config.lanHosts);
  if (config.router.kind !== 'none' && config.router.host) out.add(config.router.host);
  return [...out];
}
