import type { HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';
import { config as configSchema, type Config } from '../manifest.js';

/** The stored admin config, or the defaults when it is missing or invalid. */
export async function readConfig(host: HostServices, signal: AbortSignal): Promise<Config> {
  const raw = await abortable(signal, host.config<unknown>());
  const parsed = configSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : configSchema.parse({});
}
