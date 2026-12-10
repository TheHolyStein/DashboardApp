import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount, type Component, type ComponentProps } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { DetailData, HistoryData, Settings, Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile', detailFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');
const detailFixture = loadFixture<DetailData>(moduleDir, 'detail');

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

const fakeApi = (calls: Array<{ path: string; query?: unknown }> = []): ModuleApi => {
  const get = <T,>(path: string, query?: Record<string, string | number | boolean>): Promise<T> => {
    calls.push({ path, query });
    if (path === '/detail') return Promise.resolve(detailFixture as T);
    return Promise.resolve({ series: 'ms:nas', points: [[1, 10], [2, 20]] } satisfies HistoryData as T);
  };
  const no = (): Promise<never> => Promise.reject(new Error('read only'));
  return { get, post: no, put: no, patch: no, delete: no };
};

const settings: Settings = { targetIds: [] };
const tileProps = (over: Partial<TileProps<Snapshot, Settings>> = {}): TileProps<Snapshot, Settings> => ({
  data: snapshot,
  updatedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  settings,
  level: 'view',
  size: { w: 3, h: 2 },
  mode: 'day',
  api: fakeApi(),
  t: identityT,
  locale: 'de-DE',
  timeZone: 'Asia/Kolkata',
  isOwner: true,
  instanceId: 'i1',
  openDetail: () => undefined,
  ...over,
});

describe('Tile', () => {
  it('shows the summary and a line per target with a worded state', () => {
    const el = render(client.Tile, tileProps());
    expect(el.textContent).toContain('2 of 4 up');
    const rows = [...el.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows).toEqual(['NAS Up 18 ms', 'Router Up 4 ms', 'Blog Down', 'New service Checking']);
  });

  it('at one row high only the summary shows', () => {
    const el = render(client.Tile, tileProps({ size: { w: 2, h: 1 } }));
    expect(el.textContent).toContain('2 of 4 up');
    expect(el.querySelector('li')).toBeNull();
  });

  it('says so when there is nothing to check', () => {
    const el = render(client.Tile, tileProps({ data: { targets: [] } }));
    expect(el.textContent).toContain('No targets to check');
  });
});

describe('Detail', () => {
  it('loads uptime and history of the picked target for the window ending at the snapshot time', async () => {
    const calls: Array<{ path: string; query?: unknown }> = [];
    const props: DetailProps<Snapshot, Settings> = {
      data: snapshot,
      updatedAt: '2026-01-01T12:00:00.000Z',
      stale: false,
      settings,
      level: 'view',
      mode: 'day',
      api: fakeApi(calls),
      t: identityT,
      locale: 'de-DE',
      timeZone: 'Asia/Kolkata',
      isOwner: true,
      instanceId: 'i1',
      params: {},
      close: () => undefined,
    };
    const el = render(client.Detail, props);
    el.querySelector<HTMLButtonElement>('button.row')?.click();
    await tick();
    await tick();
    const to = Date.parse('2026-01-01T12:00:00.000Z');
    expect(calls).toEqual([
      { path: '/detail', query: { id: 'nas' } },
      { path: '/history', query: { series: 'ms:nas', from: to - 86_400_000, to } },
    ]);
    expect(el.textContent).toContain('99,93');
    expect(el.textContent).toContain('Uptime, 30 days');
  });
});
