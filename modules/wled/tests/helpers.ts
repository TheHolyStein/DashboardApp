import { createMockHostWithSetup, createMockRouter, loadFixture, type MockHost } from '@dash/module-kit/testing';
import type { ModuleServer } from '@dash/contract';
import { config as configSchema } from '../manifest.js';
import server from '../server/index.js';

export const dir = import.meta.dirname + '/..';

export const config = configSchema.parse({
  boards: [
    { id: 'desk', name: 'Desk', host: '192.168.1.40' },
    { id: 'shelf', name: 'Shelf', host: '192.168.1.41' },
    { id: 'porch', name: 'Porch', host: '192.168.1.42', icon: 'light' },
  ],
  groups: [
    { id: 'living', name: 'Living room', boardIds: ['desk', 'shelf'] },
    { id: 'outside', name: 'Outside', boardIds: ['porch'] },
  ],
  presets: [
    { id: 'cozy', name: 'Cozy Evening', state: { on: true, bri: 60, color: '#ff8800' } },
    { id: 'off', name: 'Off', state: { on: false } },
  ],
});

/** Every board answers state, info and the effect list. */
export function respondOk(host: MockHost, ids: string[] = ['40', '41', '42']): void {
  for (const n of ids) {
    host.respond(`192.168.1.${n}/json/state`, { data: loadFixture(dir, 'json-state') });
    host.respond(`192.168.1.${n}/json/info`, { data: loadFixture(dir, 'json-info') });
    host.respond(`192.168.1.${n}/json/effects`, { data: loadFixture(dir, 'json-effects') });
    host.respond(`192.168.1.${n}/json/palettes`, { data: loadFixture(dir, 'json-palettes') });
    host.respond(`192.168.1.${n}/presets.json`, { data: loadFixture(dir, 'presets') });
  }
}

export async function setup(srv: ModuleServer = server, opts: { ok?: boolean } = {}) {
  const host = await createMockHostWithSetup(srv, {
    prepare: (h) => {
      h.setConfig(config);
      h.setUsers([
        { id: 'a1', name: 'Admin', handle: 'admin', role: 'admin' },
        { id: 'm1', name: 'Member', handle: 'member' },
      ]);
      if (opts.ok !== false) respondOk(h);
    },
  });
  const router = createMockRouter(srv, host);
  const job = (name: string): Promise<void> => srv.jobs![name]!({ host, instance: null, signal: new AbortController().signal });
  return { host, router, job };
}

export const posts = (host: MockHost): Array<{ url: string; body: unknown }> =>
  host.requests.filter((r) => r.opts?.method === 'POST').map((r) => ({ url: r.url, body: JSON.parse(String(r.opts?.body)) as unknown }));

/** Lets a test switch boards off and on: requests to a host in `down` fail like an unreachable device. */
export function flaky(host: MockHost): Set<string> {
  const down = new Set<string>();
  const real = host.http.fetch.bind(host.http);
  host.http.fetch = ((url: string, o?: Parameters<typeof real>[1]) =>
    [...down].some((h) => url.includes(h)) ? Promise.reject(new Error('EHOSTUNREACH')) : real(url, o));
  return down;
}
