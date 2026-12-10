import { expect, it, vi } from 'vitest';
import type { FeatureDeps } from '../../../src/core/features.ts';
import { createOfflineState } from '../../../src/core/offline.ts';
import { offlineQuietLink } from '../../../src/core/links/offline-quiet.ts';
import { flush, linkEnv } from './env.ts';

function mk(shared: Parameters<typeof linkEnv>[3] = {}, mods: Parameters<typeof linkEnv>[1] = { network: {} }) {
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
  return { env: linkEnv([offlineQuietLink(deps)], mods, undefined, shared), changes, recover, sendSnapshot, offline };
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
});

it('offline-quiet: restart during an outage restores the flag; online afterwards triggers recover', async () => {
  const shared = { state: new Map<string, unknown>() };
  const first = mk(shared);
  await first.env.emit('net.connectivity.changed', { online: false, since: '2026-11-12T09:00:00Z' });
  // restart: a fresh flag, the persisted link state
  const second = mk(shared);
  expect(second.offline.since()).toBeNull();
  await second.env.registry.start();
  expect(second.offline.since()).toBe('2026-11-12T09:00:00Z');
  await second.env.emit('net.connectivity.changed', { online: true, since: '2026-11-12T09:30:00Z' });
  expect(second.offline.since()).toBeNull();
  expect(second.recover).toHaveBeenCalledTimes(1);
  // and the cleared state is not restored by the next restart
  const third = mk(shared);
  await third.env.registry.start();
  expect(third.offline.since()).toBeNull();
});

it('offline-quiet: every online event recovers, even when the flag was never set (restart after the outage began)', async () => {
  const { env, recover, offline } = mk();
  await env.emit('net.connectivity.changed', { online: true, since: '2026-11-12T09:30:00Z' });
  expect(offline.since()).toBeNull();
  expect(recover).toHaveBeenCalledTimes(1);
});

it('offline-quiet does not apply a restored flag while inactive, and clears it when its module is switched off', async () => {
  const shared = { state: new Map<string, unknown>() };
  const first = mk(shared);
  await first.env.emit('net.connectivity.changed', { online: false, since: 'x' });
  const inactive = mk(shared, {}); // no network module
  await inactive.env.registry.start();
  expect(inactive.offline.since()).toBeNull();

  const live = mk(shared);
  await live.env.registry.start();
  expect(live.offline.since()).toBe('x');
  live.env.modules['network']!.enabled = false; // runtime switch-off during the outage
  live.env.registry.modulesChanged();
  await flush();
  expect(live.offline.since()).toBeNull();
  live.env.modules['network']!.enabled = true;
  live.env.registry.modulesChanged();
  await flush();
  expect(live.offline.since()).toBeNull(); // not brought back: the outage is unknown now
});

it('offline-quiet clears the flag when the link is switched off', async () => {
  const { env, offline, changes } = mk();
  await env.emit('net.connectivity.changed', { online: false, since: 'x' });
  env.registry.update('offline-quiet', { enabled: false });
  await flush();
  expect(offline.since()).toBeNull();
  expect(changes).toEqual(['x', null]);
  await env.emit('net.connectivity.changed', { online: false, since: 'y' });
  expect(offline.since()).toBeNull();
});
