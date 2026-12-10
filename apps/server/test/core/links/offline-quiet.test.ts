import { expect, it, vi } from 'vitest';
import type { FeatureDeps } from '../../../src/core/features.ts';
import { createOfflineState } from '../../../src/core/offline.ts';
import { offlineQuietLink } from '../../../src/core/links/offline-quiet.ts';
import { linkEnv } from './env.ts';

function mk() {
  const changes: Array<string | null> = [];
  const offline = createOfflineState((s) => void changes.push(s));
  const recover = vi.fn();
  const sendSnapshot = vi.fn();
  const rows = [{ instanceId: 'i1' }, { instanceId: null }];
  const deps = {
    offline,
    scheduler: { recover },
    stream: { sendSnapshot },
    modules: [{ id: 'weather' }, { id: 'wled' }],
    snapshots: { needsInternet: (id: string) => id === 'weather', ofModule: () => rows },
  } as unknown as FeatureDeps;
  return { env: linkEnv([offlineQuietLink(deps)], { network: {} }), changes, recover, sendSnapshot, offline };
}

it('offline-quiet sets and clears flag and triggers spread re-run', async () => {
  const { env, changes, recover, sendSnapshot } = mk();
  await env.emit('net.connectivity.changed', { online: false, since: '2026-11-12T09:00:00Z' });
  expect(changes).toEqual(['2026-11-12T09:00:00Z']);
  expect(recover).not.toHaveBeenCalled();
  expect(sendSnapshot).toHaveBeenCalledTimes(2); // only the module that needs the internet, both rows
  expect(sendSnapshot).toHaveBeenCalledWith('weather', 'i1', { instanceId: 'i1' });
  await env.emit('net.connectivity.changed', { online: true, since: '2026-11-12T09:30:00Z' });
  expect(changes).toEqual(['2026-11-12T09:00:00Z', null]);
  expect(recover).toHaveBeenCalledTimes(1);
  expect(sendSnapshot).toHaveBeenCalledTimes(4);
  await env.emit('net.connectivity.changed', { online: true, since: '2026-11-12T09:31:00Z' });
  expect(recover).toHaveBeenCalledTimes(1); // was not offline
});

it('offline-quiet does nothing without the network module and clears the flag when switched off', async () => {
  const { env, offline, changes } = mk();
  await env.emit('net.connectivity.changed', { online: false, since: 'x' });
  env.registry.update('offline-quiet', { enabled: false });
  await new Promise((r) => setImmediate(r));
  expect(offline.since()).toBeNull();
  expect(changes).toEqual(['x', null]);
  await env.emit('net.connectivity.changed', { online: false, since: 'y' });
  expect(offline.since()).toBeNull();
});
