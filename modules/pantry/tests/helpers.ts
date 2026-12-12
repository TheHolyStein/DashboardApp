import { applyMigrations, createMockHost, createMockRouter, type MockHost, type MockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import manifest from '../manifest.js';
import type { PantryView } from '../server/snapshot.js';

export const NOW = new Date('2026-11-18T09:00:00Z');

export async function setup(): Promise<{ host: MockHost; router: MockRouter }> {
  const host = createMockHost(manifest, { now: NOW });
  applyMigrations(host, server.migrations ?? []);
  host.setUsers([
    { id: 'u1', name: 'Dana', handle: 'dani', role: 'admin', timeZone: 'UTC' },
    { id: 'u2', name: 'Eli', handle: 'eli', role: 'member', timeZone: 'UTC' },
  ]);
  await server.setup?.(host);
  return { host, router: createMockRouter(server, host) };
}

export const as = (userId: string, level: 'view' | 'edit' = 'edit') => ({ level, user: { id: userId, name: userId } });

export async function items(router: MockRouter, userId = 'u1'): Promise<PantryView> {
  const res = await router.call('GET', '/items', { ...as(userId, 'view'), query: { tz: 'UTC' } });
  if (res.status !== 200) throw new Error(`items failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as PantryView;
}
