import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount, type Component, type ComponentProps } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import manifest from '../manifest.js';
import type { NasReading, Snapshot } from '../server/adapter.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');
const reading = loadFixture<NasReading>(moduleDir, 'detail');

const mounted: Array<() => void> = [];
afterEach(() => {
  for (const u of mounted.splice(0)) u();
  document.body.replaceChildren();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the client's components are generic over their data
function render<C extends Component<any>>(component: C, props: ComponentProps<C>): HTMLElement {
  const target = document.createElement('div');
  document.body.append(target);
  const instance = mount(component as Component<Record<string, unknown>>, { target, props: props as Record<string, unknown> });
  mounted.push(() => void unmount(instance));
  flushSync();
  return target;
}

const stub = (get: ModuleApi['get']): ModuleApi => ({
  get,
  post: () => Promise.reject(new Error('no')),
  put: () => Promise.reject(new Error('no')),
  patch: () => Promise.reject(new Error('no')),
  delete: () => Promise.reject(new Error('no')),
});

const tileProps = (data: Snapshot | undefined, over: Partial<TileProps<Snapshot>> = {}): TileProps<Snapshot> => ({
  data,
  updatedAt: '2026-11-21T12:00:00.000Z',
  stale: false,
  settings: {},
  level: 'view',
  size: manifest.tile.default,
  mode: 'day',
  api: stub(() => Promise.reject(new Error('no'))),
  t: identityT,
  locale: 'en-US',
  timeZone: 'UTC',
  isOwner: true,
  instanceId: 'i1',
  openDetail: () => undefined,
  ...over,
});

describe('tile', () => {
  it('degraded badge uses warn colour token', () => {
    const el = render(client.Tile, tileProps({ ...(snapshot as object), status: 'degraded' } as Snapshot));
    const badge = el.querySelector<HTMLElement>('.badge');
    expect(badge?.dataset['status']).toBe('degraded');
    expect(badge?.style.getPropertyValue('--badge')).toBe('var(--db-warn)');
    expect(badge?.textContent?.trim()).toBe('Degraded');
  });

  it('failed uses the crit token and ok the ok token; offline shows as failed', () => {
    const base = snapshot as Extract<Snapshot, { online: boolean }>;
    expect(render(client.Tile, tileProps({ ...base, status: 'failed' })).querySelector<HTMLElement>('.badge')?.style.getPropertyValue('--badge')).toBe('var(--db-crit)');
    expect(render(client.Tile, tileProps({ ...base, status: 'ok' })).querySelector<HTMLElement>('.badge')?.style.getPropertyValue('--badge')).toBe('var(--db-ok)');
    const off = render(client.Tile, tileProps({ ...base, online: false }));
    expect(off.querySelector('.badge')?.textContent?.trim()).toBe('Offline');
  });

  it('shows the usage bar as a meter', () => {
    const el = render(client.Tile, tileProps(snapshot));
    const meter = el.querySelector('[role="meter"]');
    expect(meter?.getAttribute('aria-valuenow')).toBe('50');
  });

  it('needsSetup hint for admin vs member', () => {
    const data: Snapshot = { needsSetup: true, hint: 'snmpPending' };
    expect(render(client.Tile, tileProps(data, { isOwner: true })).textContent).toContain('SNMP adapter pending');
    const member = render(client.Tile, tileProps(data, { isOwner: false }));
    expect(member.textContent).toContain('Not set up yet');
    expect(member.textContent).not.toContain('SNMP');
  });
});

describe('detail', () => {
  const detailProps = (api: ModuleApi, over: Partial<DetailProps<Snapshot>> = {}): DetailProps<Snapshot> => ({
    data: snapshot,
    updatedAt: '2026-11-21T12:00:00.000Z',
    stale: false,
    settings: {},
    level: 'view',
    mode: 'day',
    api,
    t: identityT,
    locale: 'en-US',
    timeZone: 'UTC',
    isOwner: true,
    instanceId: 'i1',
    params: {},
    close: () => undefined,
    ...over,
  });

  it('loads the reading and lists volumes with RAID type and every disk', async () => {
    const calls: string[] = [];
    const api = stub(<T,>(path: string) => {
      calls.push(path);
      return Promise.resolve((path === '/detail' ? reading : { series: 'x', points: [] }) as T);
    });
    const el = render(client.Detail, detailProps(api));
    await tick();
    await tick();
    expect(el.textContent).toContain('raid_1');
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(el.querySelector('tr[data-status="warning"]')?.textContent).toContain('Drive 2');
    expect(calls).toContain('/history');
  });

  it('shows a message when there is no reading, and no edit controls', async () => {
    const el = render(client.Detail, detailProps(stub(() => Promise.reject(new Error('404')))));
    await tick();
    await tick();
    expect(el.textContent).toContain('No reading yet');
    expect(el.querySelector('[data-edit]')).toBeNull();
  });
});
