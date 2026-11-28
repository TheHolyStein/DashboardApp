import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { History, Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');

const mounted: Array<() => void> = [];
afterEach(() => {
  for (const u of mounted.splice(0)) u();
  document.body.replaceChildren();
});

function render(component: unknown, props: object): HTMLElement {
  const target = document.createElement('div');
  document.body.append(target);
  const instance = mount(component as Component<Record<string, unknown>>, { target, props: props as Record<string, unknown> });
  mounted.push(() => void unmount(instance));
  flushSync();
  return target;
}

const failApi: ModuleApi = {
  get: () => Promise.reject(new Error('offline')),
  post: () => Promise.reject(new Error('offline')),
  put: () => Promise.reject(new Error('offline')),
  patch: () => Promise.reject(new Error('offline')),
  delete: () => Promise.reject(new Error('offline')),
};

const tileProps = (over: Partial<TileProps<Snapshot>> = {}): TileProps<Snapshot> => ({
  data: snapshot,
  updatedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  settings: {},
  level: 'view',
  size: { w: 3, h: 2 },
  mode: 'day',
  api: failApi,
  t: identityT,
  locale: 'en-US',
  timeZone: 'UTC',
  isOwner: false,
  instanceId: 'i1',
  openDetail: () => undefined,
  ...over,
});

describe('tile', () => {
  it('at the minimum size shows only the four headline figures', () => {
    const el = render(client.Tile, tileProps({ size: { w: 2, h: 1 } }));
    expect(el.textContent).toContain('30%');
    expect(el.textContent).toContain('75%');
    expect(el.textContent).toContain('47.5 °C');
    expect(el.textContent).toContain('86%');
    expect(el.textContent).not.toContain('Backup');
  });

  it('with room shows uptime, load and the backup time; a missing sensor shows a dash', () => {
    const el = render(client.Tile, tileProps({ data: { ...snapshot, tempC: null } }));
    expect(el.textContent).toContain('1d 2h');
    expect(el.textContent).toContain('0.42');
    expect(el.textContent).toContain('Jan 1, 2026');
    expect(el.textContent).not.toContain('°C');
  });
});

describe('detail', () => {
  it('asks for the four series with the snapshot time as the end of the range', async () => {
    const get = vi.fn((_path: string, query?: Record<string, string | number | boolean>) =>
      Promise.resolve({ series: query?.['series'], points: [[1767268800000, 10]] } as History),
    );
    const props = { data: snapshot, updatedAt: '2026-01-01T12:00:00.000Z', api: { ...failApi, get } as ModuleApi, t: identityT, locale: 'en-US', timeZone: 'UTC' };
    const el = render(client.Detail, props);
    await tick();
    expect(get.mock.calls.map((c) => c[1]?.['series'])).toEqual(['cpu', 'mem', 'temp', 'disk']);
    expect(get.mock.calls[0]?.[1]).toMatchObject({ to: Date.parse('2026-01-01T12:00:00.000Z') });
    expect(el.textContent).toContain('Dashboard memory');
  });

  it('shows an alert when the history cannot be loaded', async () => {
    const el = render(client.Detail, { data: snapshot, updatedAt: null, api: failApi, t: identityT, locale: 'en-US', timeZone: 'UTC' });
    await vi.waitFor(() => expect(el.querySelector('[role="alert"]')).not.toBeNull());
  });
});
