import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount, type Component, type ComponentProps } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { DetailProps, ModuleApi, SettingsProps, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import { cleanup, render as tlRender } from '@testing-library/svelte';
import client from '../client/index.js';
import { settings as settingsSchema, type ItemsData, type Settings, type Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');
const defaults = settingsSchema.parse({});
const FIRST = '1'.repeat(64);
const readAnswer = (rev: number, epoch = 'e1'): ItemsData => ({
  epoch,
  rev,
  items: [{ id: FIRST, feedTitle: 'Example News', title: 'Council approves new bike lanes', link: null, summary: '', publishedAt: null, imageHash: null, read: true }],
  feeds: [],
});

const mounted: Array<() => void> = [];
afterEach(() => {
  cleanup();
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

interface Call {
  method: string;
  path: string;
  body?: unknown;
}
const fakeApi = (calls: Call[], answers: Record<string, unknown> = {}, fail = false): ModuleApi => {
  const answer = <T,>(method: string, path: string, body?: unknown): Promise<T> => {
    calls.push({ method, path, ...(body === undefined ? {} : { body }) });
    if (fail) return Promise.reject(new Error('down'));
    return Promise.resolve((answers[`${method} ${path}`] ?? { ok: true }) as T);
  };
  return {
    get: <T,>(path: string) => answer<T>('GET', path),
    post: <T,>(path: string, body?: unknown) => answer<T>('POST', path, body),
    put: <T,>(path: string) => answer<T>('PUT', path),
    patch: <T,>(path: string) => answer<T>('PATCH', path),
    delete: <T,>(path: string) => answer<T>('DELETE', path),
  };
};

const tileProps = (over: Partial<TileProps<Snapshot, Settings>> = {}): TileProps<Snapshot, Settings> => ({
  data: snapshot,
  updatedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  settings: defaults,
  level: 'view',
  size: { w: 4, h: 3 },
  mode: 'day',
  api: fakeApi([]),
  t: identityT,
  locale: 'de-DE',
  timeZone: 'Asia/Kolkata',
  isOwner: true,
  instanceId: 'i1',
  openDetail: () => undefined,
  ...over,
});

const detailProps = (over: Partial<DetailProps<Snapshot, Settings>> = {}): DetailProps<Snapshot, Settings> => ({
  data: snapshot,
  updatedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  settings: defaults,
  level: 'edit',
  mode: 'day',
  api: fakeApi([]),
  t: identityT,
  locale: 'de-DE',
  timeZone: 'Asia/Kolkata',
  isOwner: true,
  instanceId: 'i1',
  params: {},
  close: () => undefined,
  ...over,
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await tick();
};

describe('Tile', () => {
  it('shows headlines with feed name and an unread dot only on unread ones', () => {
    const el = render(client.Tile, tileProps());
    const rows = [...el.querySelectorAll('li')];
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain('Council approves new bike lanes');
    expect(rows[0]?.textContent).toContain('Example News');
    expect(rows[0]?.querySelector('.dot')).not.toBeNull();
    expect(rows[1]?.querySelector('.dot')).toBeNull();
  });

  it('headline click marks read', async () => {
    const calls: Call[] = [];
    const opened: Array<Record<string, string> | undefined> = [];
    const el = render(client.Tile, tileProps({ api: fakeApi(calls, { 'POST /read': readAnswer(2) }), openDetail: (p) => opened.push(p) }));
    el.querySelector<HTMLButtonElement>('button.headline')?.click();
    await settle();
    expect(calls).toEqual([{ method: 'POST', path: '/read', body: { ids: [FIRST] } }]);
    expect(opened).toEqual([{ item: FIRST }]);
    expect(el.querySelectorAll('.dot')).toHaveLength(1);
  });

  it('a stale push (lower rev) is ignored, an equal or newer one applied, a new epoch always wins', async () => {
    const mk = (epoch: string, rev: number, read: boolean): Snapshot => ({
      epoch,
      rev,
      items: [{ id: FIRST, feedTitle: 'F', title: 'Headline', publishedAt: null, imageHash: null, summary: '', read }],
    });
    const { container, rerender } = tlRender(client.Tile, { props: tileProps({ data: mk('e1', 5, true) }) });
    const dots = (): number => container.querySelectorAll('.dot').length;
    expect(dots()).toBe(0);
    await rerender(tileProps({ data: mk('e1', 4, false) })); // older: ignored
    expect(dots()).toBe(0);
    await rerender(tileProps({ data: mk('e1', 5, false) })); // equal: applied
    expect(dots()).toBe(1);
    await rerender(tileProps({ data: mk('e1', 6, true) }));
    expect(dots()).toBe(0);
    await rerender(tileProps({ data: mk('e2', 1, false) })); // restart: lower rev, new epoch
    expect(dots()).toBe(1);
  });

  it('a stale answer of a read call does not undo newer pushed data', async () => {
    const data: Snapshot = { epoch: 'e1', rev: 9, items: [{ id: FIRST, feedTitle: 'F', title: 'Headline', publishedAt: null, imageHash: null, summary: '', read: false }] };
    const el = render(client.Tile, tileProps({ data, api: fakeApi([], { 'POST /read': readAnswer(3) }) }));
    el.querySelector<HTMLButtonElement>('button.headline')?.click();
    await settle();
    expect(el.querySelectorAll('.dot')).toHaveLength(1);
  });

  it('a failed mark-read still opens the detail and says so', async () => {
    const opened: unknown[] = [];
    const el = render(client.Tile, tileProps({ api: fakeApi([], {}, true), openDetail: (p) => opened.push(p) }));
    el.querySelector<HTMLButtonElement>('button.headline')?.click();
    await settle();
    expect(opened).toHaveLength(1);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('not the owner: headlines are plain text and no route is called', () => {
    const calls: Call[] = [];
    const el = render(client.Tile, tileProps({ isOwner: false, api: fakeApi(calls) }));
    expect(el.querySelector('button')).toBeNull();
    expect(el.textContent).toContain('Council approves new bike lanes');
    expect(calls).toEqual([]);
  });

  it('shows a thumbnail only from the module route, and only when images are on', () => {
    const hash = 'ab'.repeat(32);
    const data: Snapshot = { epoch: 'e1', rev: 1, items: [{ id: FIRST, feedTitle: 'F', title: 'T', publishedAt: null, imageHash: hash, summary: '', read: false }] };
    const off = render(client.Tile, tileProps({ data }));
    expect(off.querySelector('img')).toBeNull();
    const on = render(client.Tile, tileProps({ data, settings: { ...defaults, showImages: true } }));
    expect(on.querySelector('img')?.getAttribute('src')).toBe(`/api/m/rss/img/${hash}?thumb=1`);
  });

  it('needs setup: hint for the owner, other text for others', () => {
    const owner = render(client.Tile, tileProps({ data: { epoch: 'e1', rev: 1, needsSetup: true } }));
    expect(owner.textContent).toContain('Open settings to add feeds');
    const other = render(client.Tile, tileProps({ data: { epoch: 'e1', rev: 1, needsSetup: true }, isOwner: false }));
    expect(other.textContent).toContain('Not set up yet');
  });
});

describe('Detail', () => {
  const full: ItemsData = {
    epoch: 'e1',
    rev: 1,
    items: [
      { id: FIRST, feedTitle: 'Example News', title: 'Council <img src=x onerror=alert(1)>', link: 'https://news.example.com/a/1', summary: 'Plain summary', publishedAt: '2025-12-31T21:00:00.000Z', imageHash: null, read: false },
      { id: '2'.repeat(64), feedTitle: 'Example News', title: 'Bad link', link: 'javascript:alert(1)', summary: '', publishedAt: null, imageHash: null, read: true },
    ],
    feeds: [{ url: 'https://news.example.com/rss', title: 'Example News', error: false }, { url: 'https://down.example.com/rss', title: 'Down feed', error: true }],
  };

  it('lists items with a safe original link, text-only titles and the broken feed named', async () => {
    const el = render(client.Detail, detailProps({ api: fakeApi([], { 'GET /items': full }) }));
    await settle();
    expect(el.querySelectorAll('li')).toHaveLength(2);
    expect(el.querySelector('li img')).toBeNull();
    expect(el.textContent).toContain('Council <img src=x onerror=alert(1)>');
    const links = [...el.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe('https://news.example.com/a/1');
    expect(links[0]?.getAttribute('target')).toBe('_blank');
    expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(el.querySelector('.warn')?.textContent).toContain('Down feed');
  });

  it('mark read and read later call their routes; read later is an edit control', async () => {
    const calls: Call[] = [];
    const el = render(client.Detail, detailProps({ api: fakeApi(calls, { 'GET /items': full, 'POST /read': { ...full, rev: 2, items: full.items.map((i) => ({ ...i, read: true })) } }) }));
    await settle();
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('button')];
    const later = buttons.find((b) => b.hasAttribute('data-edit'));
    expect(later?.textContent).toContain('Read later');
    later?.click();
    buttons.find((b) => b.textContent?.includes('Mark read'))?.click();
    await settle();
    expect(calls).toEqual([
      { method: 'GET', path: '/items' },
      { method: 'POST', path: '/later', body: { id: FIRST } },
      { method: 'POST', path: '/read', body: { ids: [FIRST] } },
    ]);
  });

  it('at view level there is no edit control, and a viewer who is not the owner gets no actions', async () => {
    const view = render(client.Detail, detailProps({ level: 'view', api: fakeApi([], { 'GET /items': full }) }));
    await settle();
    expect(view.querySelector('[data-edit]')).toBeNull();
    const calls: Call[] = [];
    const shared = render(client.Detail, detailProps({ isOwner: false, api: fakeApi(calls, { 'GET /items': full }) }));
    await settle();
    expect(shared.querySelector('[data-edit]')).toBeNull();
    expect(calls).toEqual([]); // not the owner: the snapshot is all there is, no caller-scoped route
    expect([...shared.querySelectorAll('button')].some((b) => b.textContent?.includes('Mark read'))).toBe(false);
  });

  it('falls back to the snapshot when the list cannot be loaded', async () => {
    const el = render(client.Detail, detailProps({ api: fakeApi([], {}, true) }));
    await settle();
    expect(el.querySelectorAll('li')).toHaveLength(3);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });
});

describe('Settings', () => {
  const settingsProps = (api: ModuleApi, value: Settings, onChange: (v: Settings) => void): SettingsProps<Settings> => ({
    instanceId: 'i1',
    value,
    onChange,
    api,
    t: identityT,
    locale: 'de-DE',
    timeZone: 'Asia/Kolkata',
    isOwner: true,
  });
  const withFeed: Settings = { ...defaults, feeds: [{ url: 'https://news.example.com/rss', title: '' }] };
  const testButton = (el: HTMLElement): HTMLButtonElement | undefined =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Test');

  it('test button shows feed title or error', async () => {
    const calls: Call[] = [];
    const changes: Settings[] = [];
    const ok = render(
      client.Settings!,
      settingsProps(fakeApi(calls, { 'POST /test': { ok: true, title: 'Example News', count: 12 } }), withFeed, (v) => changes.push(v)),
    );
    testButton(ok)?.click();
    await settle();
    expect(calls).toEqual([{ method: 'POST', path: '/test', body: { url: 'https://news.example.com/rss' } }]);
    expect(ok.querySelector('.result')?.textContent).toContain('Example News');
    expect(ok.querySelector('.result')?.textContent).toContain('12');
    expect(changes.at(-1)?.feeds[0]?.title).toBe('Example News');

    const bad = render(client.Settings!, settingsProps(fakeApi([], { 'POST /test': { ok: false, title: '', count: 0 } }), withFeed, () => undefined));
    testButton(bad)?.click();
    await settle();
    expect(bad.querySelector('.result')?.textContent).toContain('could not be read');

    const down = render(client.Settings!, settingsProps(fakeApi([], {}, true), withFeed, () => undefined));
    testButton(down)?.click();
    await settle();
    expect(down.querySelector('.result')?.textContent).toContain('could not be read');
  });

  it('adds and removes feed rows', () => {
    const changes: Settings[] = [];
    const el = render(client.Settings!, settingsProps(fakeApi([]), withFeed, (v) => changes.push(v)));
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Add a feed')?.click();
    expect(changes.at(-1)?.feeds).toEqual([...withFeed.feeds, { url: '', title: '' }]);
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Remove')?.click();
    expect(changes.at(-1)?.feeds).toEqual([]);
  });
});
