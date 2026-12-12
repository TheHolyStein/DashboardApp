import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component, type ComponentProps } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { DetailProps, ModuleApi, SettingsProps, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import { hexToHs, hsToHex } from '../client/color.js';
import { settings as settingsSchema, type Settings, type Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');
const defaults: Settings = settingsSchema.parse({});

const mounted: Array<() => void> = [];
afterEach(() => {
  vi.useRealTimers();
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
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await tick();
};

const fakeApi = (post: ModuleApi['post'] = (() => Promise.resolve({ ok: [], failed: [] })) as ModuleApi['post'], get?: ModuleApi['get']): ModuleApi => ({
  get: get ?? (() => Promise.reject(new Error('offline'))),
  post,
  put: () => Promise.reject(new Error('offline')),
  patch: () => Promise.reject(new Error('offline')),
  delete: () => Promise.reject(new Error('offline')),
});

const tileProps = (api: ModuleApi, over: Partial<TileProps<Snapshot, Settings>> = {}): TileProps<Snapshot, Settings> => ({
  data: snapshot,
  updatedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  settings: defaults,
  level: 'edit',
  size: { w: 4, h: 2 },
  mode: 'day',
  api,
  t: identityT,
  locale: 'en',
  timeZone: 'UTC',
  isOwner: true,
  instanceId: 'i1',
  openDetail: () => undefined,
  ...over,
});
const detailProps = (api: ModuleApi, over: Partial<DetailProps<Snapshot, Settings>> = {}): DetailProps<Snapshot, Settings> => ({
  data: snapshot,
  updatedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  settings: defaults,
  level: 'edit',
  mode: 'day',
  api,
  t: identityT,
  locale: 'en',
  timeZone: 'UTC',
  isOwner: true,
  instanceId: 'i1',
  params: {},
  close: () => undefined,
  ...over,
});

const button = (el: HTMLElement, name: string): HTMLButtonElement =>
  [...el.querySelectorAll<HTMLButtonElement>('button.tgt')].find((b) => b.querySelector('.name')?.textContent === name)!;

describe('Tile', () => {
  it('toggle sends apply and updates optimistically', async () => {
    let finish!: (v: unknown) => void;
    const post = vi.fn(() => new Promise((r) => (finish = r)));
    const el = render(client.Tile, tileProps(fakeApi(post as unknown as ModuleApi['post'])));
    const living = button(el, 'Living room');
    expect(living.getAttribute('aria-pressed')).toBe('mixed');
    living.click();
    flushSync();
    expect(post).toHaveBeenCalledWith('/apply', { target: 'living', patch: { on: false } });
    expect(button(el, 'Living room').getAttribute('aria-pressed')).toBe('false'); // before the answer
    expect(button(el, 'Desk').getAttribute('aria-pressed')).toBe('false'); // members follow
    finish({ ok: ['desk', 'shelf'], failed: [] });
    await settle();
    expect(button(el, 'Living room').getAttribute('aria-pressed')).toBe('false');
  });

  it('a failed request puts the real state back and says so', async () => {
    const post = vi.fn(() => Promise.reject(new Error('offline')));
    const el = render(client.Tile, tileProps(fakeApi(post as unknown as ModuleApi['post'])));
    button(el, 'Living room').click();
    await settle();
    expect(button(el, 'Living room').getAttribute('aria-pressed')).toBe('mixed');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Could not reach every light.');
  });

  it('offline board control disabled', () => {
    const el = render(client.Tile, tileProps(fakeApi()));
    const porch = button(el, 'Porch');
    expect(porch.disabled).toBe(true);
    expect(porch.textContent).toContain('No connection');
    expect(button(el, 'Desk').disabled).toBe(false);
    porch.click();
    flushSync();
  });

  it('view user sees state but no controls', () => {
    const el = render(client.Tile, tileProps(fakeApi(), { level: 'view' }));
    expect(el.querySelector('button')).toBeNull();
    expect(el.querySelector('[data-edit]')).toBeNull();
    expect(el.textContent).toContain('Some on');
    expect(el.textContent).toContain('Living room');
  });

  it('shows the configured targets in the configured order', () => {
    const el = render(client.Tile, tileProps(fakeApi(), { settings: { ...defaults, targets: ['shelf', 'living'] } }));
    expect([...el.querySelectorAll('.name')].map((n) => n.textContent)).toEqual(['Shelf', 'Living room']);
  });

  it('slider debounced to one call', async () => {
    vi.useFakeTimers();
    const post = vi.fn(() => Promise.resolve({ ok: ['desk'], failed: [] }));
    const el = render(client.Tile, tileProps(fakeApi(post as unknown as ModuleApi['post']), { settings: { ...defaults, targets: ['desk'], showBrightness: true } }));
    const slider = el.querySelector<HTMLInputElement>('input[type="range"]')!;
    for (const v of ['50', '80', '120']) {
      slider.value = v;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(post).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/apply', { target: 'desk', patch: { bri: 120 } });
  });

  it('needs setup without boards', () => {
    const empty = { boards: [], groups: [] };
    expect(render(client.Tile, tileProps(fakeApi(), { data: empty })).textContent).toContain('Open settings to set up');
    expect(render(client.Tile, tileProps(fakeApi(), { data: empty, level: 'view' })).textContent).toContain('Not set up yet');
  });
});

describe('Detail', () => {
  const getApi = (post: ModuleApi['post']): ModuleApi =>
    fakeApi(post, ((path: string) => {
      if (path === '/presets') return Promise.resolve([{ id: 'cozy', name: 'Cozy' }]);
      if (path.endsWith('/effects')) return Promise.resolve({ effects: [{ id: 0, name: 'Solid' }, { id: 8, name: 'Rainbow' }] });
      if (path.endsWith('/presets')) return Promise.resolve([{ id: 1, name: 'Warm white' }]);
      return Promise.reject(new Error('unexpected'));
    }) as ModuleApi['get']);

  it('lists groups and boards with controls, and applies a scene to a target', async () => {
    const post = vi.fn(() => Promise.resolve({ ok: [], failed: [] }));
    const el = render(client.Detail, detailProps(getApi(post as unknown as ModuleApi['post'])));
    await settle();
    expect(el.querySelectorAll('article')).toHaveLength(5);
    expect(el.querySelectorAll('[role="slider"][aria-label="Colour"]')).toHaveLength(5);
    const cozy = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Cozy')!;
    cozy.click();
    await settle();
    expect(post).toHaveBeenCalledWith('/apply', { target: 'all', presetId: 'cozy' });
  });

  it('offers effects (searchable) and the board presets of a board', async () => {
    const post = vi.fn(() => Promise.resolve({ ok: ['desk'], failed: [] }));
    const el = render(client.Detail, detailProps(getApi(post as unknown as ModuleApi['post'])));
    await settle();
    const deskCard = [...el.querySelectorAll('article')].find((a) => a.querySelector('h4')?.textContent === 'Desk')!;
    [...deskCard.querySelectorAll('button')].find((b) => b.textContent === 'Effects and presets')!.click();
    await settle();
    expect(deskCard.textContent).toContain('Warm white');
    const search = deskCard.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'rain';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    const fx = [...deskCard.querySelectorAll('ul[aria-label="Effects"] button')];
    expect(fx.map((b) => b.textContent?.trim())).toEqual(['Rainbow']);
    fx[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(post).toHaveBeenCalledWith('/apply', { target: 'desk', patch: { fx: 8 } });
  });

  it('offline board control disabled', async () => {
    const el = render(client.Detail, detailProps(getApi(vi.fn() as unknown as ModuleApi['post'])));
    await settle();
    const porch = [...el.querySelectorAll('article')].find((a) => a.querySelector('h4')?.textContent === 'Porch')!;
    expect(porch.textContent).toContain('Offline');
    expect([...porch.querySelectorAll('button')].every((b) => b.disabled)).toBe(true);
    expect(porch.querySelector('input[type="range"]')?.hasAttribute('disabled')).toBe(true);
    expect(porch.querySelector('[role="slider"]')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('view user sees state but no controls', async () => {
    const el = render(client.Detail, detailProps(fakeApi(), { level: 'view' }));
    await settle();
    expect(el.querySelector('[data-edit]')).toBeNull();
    expect(el.querySelector('input, select')).toBeNull();
    expect(el.textContent).toContain('Some on');
  });

  it('keyboard moves the colour wheel hue, debounced to one call', async () => {
    vi.useFakeTimers();
    const post = vi.fn(() => Promise.resolve({ ok: ['desk'], failed: [] }));
    const el = render(client.Detail, detailProps(getApi(post as unknown as ModuleApi['post'])));
    await vi.advanceTimersByTimeAsync(0);
    const deskCard = [...el.querySelectorAll('article')].find((a) => a.querySelector('h4')?.textContent === 'Desk')!;
    const wheel = deskCard.querySelector<HTMLElement>('[role="slider"]')!;
    for (let i = 0; i < 3; i++) wheel.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await vi.advanceTimersByTimeAsync(150);
    expect(post).toHaveBeenCalledTimes(1);
    const body = post.mock.calls[0] as unknown as [string, { patch: { color: string } }];
    expect(body[1].patch.color).toBe(hsToHex(hexToHs('#ff8800').h + 15, hexToHs('#ff8800').s));
  });
});

describe('color', () => {
  it('round-trips hue and saturation through hex', () => {
    expect(hsToHex(0, 1)).toBe('#ff0000');
    expect(hsToHex(120, 1)).toBe('#00ff00');
    expect(hsToHex(0, 0)).toBe('#ffffff');
    expect(hexToHs('#ff8800')).toEqual({ h: 32, s: 1 });
  });
});

const settingsGet = (admin: boolean): ModuleApi['get'] =>
  ((path: string) => Promise.resolve(path === '/me' ? { admin } : snapshot)) as ModuleApi['get'];

describe('Settings', () => {
  const props = (api: ModuleApi, over: Partial<SettingsProps<Settings>> = {}): SettingsProps<Settings> => ({
    value: defaults,
    onChange: () => undefined,
    api,
    t: identityT,
    locale: 'en',
    timeZone: 'UTC',
    isOwner: true,
    instanceId: 'i1',
    ...over,
  });

  it('picks targets from the known boards and groups, and sets the brightness option', async () => {
    const onChange = vi.fn();
    const el = render(client.Settings!, props(fakeApi(undefined, settingsGet(true)), { onChange }));
    await settle();
    const boxes = [...el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes).toHaveLength(6); // 2 groups, 3 boards, the brightness option
    boxes[0]!.click();
    expect(onChange).toHaveBeenCalledWith({ targets: ['living'], showBrightness: false });
  });

  it('hides the network search from non-admins', async () => {
    const el = render(client.Settings!, props(fakeApi(undefined, settingsGet(false))));
    await settle();
    expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'Search the network')).toBe(false);
  });

  it('discovery lists hosts, and says so when the scanner is unavailable', async () => {
    const post = vi.fn(() => Promise.resolve({ hosts: [{ name: 'wled-desk', ip: '192.168.1.40' }], unavailable: false }));
    const el = render(client.Settings!, props(fakeApi(post as unknown as ModuleApi['post'], settingsGet(true))));
    await settle();
    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Search the network')!.click();
    await settle();
    expect(post).toHaveBeenCalledWith('/discover');
    expect(el.textContent).toContain('192.168.1.40');

    const off = render(
      client.Settings!,
      props(fakeApi((() => Promise.resolve({ hosts: [], unavailable: true })) as ModuleApi['post'], settingsGet(true))),
    );
    await settle();
    [...off.querySelectorAll('button')].find((b) => b.textContent === 'Search the network')!.click();
    await settle();
    expect(off.textContent).toContain('network scanner is not available');
  });
});
