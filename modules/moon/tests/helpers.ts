import type { ModuleInstance } from '@dash/contract';
import { createMockHostWithSetup, loadFixture, type MockHost } from '@dash/module-kit/testing';
import { settings as settingsSchema, type Config, type Settings } from '../manifest.js';
import server from '../server/index.js';

export const dir = import.meta.dirname + '/..';
/** Six hours into the recorded marine fixture (2026-11-28T00:00Z to 2026-12-04T23:00Z). */
export const NOW = new Date('2026-11-28T06:00:00.000Z');
export const BERLIN = { lat: 52.52, lon: 13.41 };
export const CUXHAVEN = { name: 'Cuxhaven', lat: 53.87, lon: 8.7 };

export const instance = (id: string, over: Partial<Settings> = {}): ModuleInstance<Settings> => ({
  id,
  ownerId: 'u1',
  pageId: 'p1',
  settings: settingsSchema.parse(over),
});

export function respondMarine(host: MockHost): void {
  host.respond('marine-api.open-meteo.com', { data: loadFixture(dir, 'marine') });
}

export async function setup(
  opts: { config?: Partial<Config>; instances?: Array<ModuleInstance<Settings>>; now?: Date; respond?: boolean; prepare?: (h: MockHost) => void } = {},
) {
  const host = await createMockHostWithSetup(server, {
    now: opts.now ?? NOW,
    prepare: (h) => {
      h.setConfig(opts.config ?? { home: BERLIN });
      h.setInstances(opts.instances ?? []);
      if (opts.respond !== false) respondMarine(h);
      opts.prepare?.(h);
    },
  });
  const job = (name: 'moon' | 'tides', inst: ModuleInstance<Settings> | null = null, signal = new AbortController().signal): Promise<void> => {
    const fn = server.jobs?.[name];
    if (!fn) throw new Error(`no job ${name}`);
    return fn({ host, instance: inst, signal });
  };
  return { host, job };
}
