import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import { DashError, type DetailProps, type ModuleApi, type ModuleClient, type TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import { reactiveProps } from './reactive.svelte.js';
import { parseQuickAdd } from '../client/model.js';
import { settings as settingsSchema, type ItemList, type Settings, type Snapshot, type WireItem } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile', detailFixture: 'detail' });

const fixture = loadFixture<Snapshot>(moduleDir, 'tile');
const settings: Settings = settingsSchema.parse({});
const EPOCH = fixture.epoch;
const NOW = '2026-11-18T09:00:00.000Z';

const mounted: Array<() => void> = [];
beforeEach(() => {
  vi.setSystemTime(new Date(NOW)); // only the clock: timers stay real
});
afterEach(() => {
  vi.useRealTimers();
  while (mounted.length > 0) mounted.pop()?.();
  document.body.innerHTML = '';
});

function show(component: ModuleClient['Tile'] | ModuleClient['Detail'], props: object): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'));
  const instance = mount(component as unknown as Component<Record<string, unknown>>, { target, props: props as Record<string, unknown> });
  mounted.push(() => void unmount(instance));
  flushSync();
  return target;
}

type Calls = { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
function fakeApi(over: Partial<Calls> = {}): Calls {
  const reject = () => vi.fn(() => Promise.reject(new Error('unexpected call')));
  return { get: reject(), post: reject(), put: reject(), patch: reject(), delete: reject(), ...over };
}
/** A route call that never answers: the tile shows its snapshot. */
const pending = () => vi.fn(() => new Promise<never>(() => undefined));
const asApi = (api: Calls): ModuleApi => api as unknown as ModuleApi;

function tileProps(over: Partial<Omit<TileProps<Snapshot, Settings>, 'api'>> & { api?: Calls } = {}): TileProps<Snapshot, Settings> {
  const { api = fakeApi({ get: pending() }), ...rest } = over;
  return {
    data: fixture,
    updatedAt: NOW,
    stale: false,
    settings,
    instanceId: 'inst-1',
    level: 'edit',
    size: { w: 3, h: 4 },
    mode: 'day',
    api: asApi(api),
    t: identityT,
    locale: 'en',
    timeZone: 'UTC',
    isOwner: true,
    openDetail: () => undefined,
    ...rest,
  };
}

const wire = (over: Partial<WireItem> & { id: string; title: string }): WireItem => ({
  list: 'week', icon: null, note: null, qty: null, due: null, ownerId: 'u1', assigneeId: null, visibility: 'shared', done: false,
  doneAt: null, doneBy: null, version: 1, url: null, parentId: null, progress: null, fromCalendar: false, repeatEvery: null, repeatUnit: null, rotation: [], rotationIdx: 0,
  createdAt: NOW, updatedAt: NOW, bucket: 'none', ...over,
});
const stamp = { epoch: EPOCH, rev: 5, userId: 'u1' };
const fixtureList = (over: Record<string, Partial<WireItem>> = {}, rev = 6): ItemList =>
  itemList(fixture.items.map((i) => wire({ id: i.id, title: i.title, icon: i.icon, list: i.list, due: i.due, done: i.done, version: i.version, ...over[i.id] })), rev);
const itemList = (items: WireItem[], rev = 5, order: ItemList['order'] = {}): ItemList => ({ ...stamp, rev, items, order });

function detailProps(api: Calls, over: Partial<Omit<DetailProps<Snapshot, Settings>, 'api'>> = {}): DetailProps<Snapshot, Settings> {
  return {
    data: fixture, updatedAt: NOW, stale: false, settings, instanceId: 'inst-1', level: 'edit', mode: 'day', api: asApi(api), t: identityT, locale: 'en', timeZone: 'UTC',
    isOwner: true, params: {}, close: () => undefined, ...over,
  };
}
const USERS = [{ id: 'u1', name: 'Dana', handle: 'dani' }, { id: 'u2', name: 'Eli', handle: 'eli' }];
const detailApi = (list: ItemList, over: Partial<Calls> = {}) =>
  fakeApi({
    get: vi.fn((path: string) => Promise.resolve(path === '/users' ? USERS : list)),
    ...over,
  });
const byText = (root: ParentNode, selector: string, text: string): HTMLElement => {
  const el = [...root.querySelectorAll<HTMLElement>(selector)].find((e) => e.textContent?.trim() === text);
  if (!el) throw new Error(`no ${selector} with text "${text}"`);
  return el;
};
/** Lets every pending promise callback run, then flushes Svelte. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 2; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
  }
};

describe('Tile', () => {
  test('checkbox calls done with version', async () => {
    const api = fakeApi({ get: pending(), post: vi.fn(() => Promise.resolve(fixtureList({ i3: { done: true, version: 5 } }))) });
    const root = show(client.Tile, tileProps({ api, settings: { ...settings, hideDone: false } }));
    const box = root.querySelector<HTMLInputElement>('li[data-id="i3"] input[type=checkbox]')!;
    expect(box).toBeTruthy();
    box.click();
    await settle();
    expect(api.post).toHaveBeenCalledWith('/items/i3/done', { version: 4, done: true });
    expect(root.querySelector('li[data-id="i3"]')?.classList.contains('done')).toBe(true); // shown at once
  });

  test('quick add with @dani sets assignee', async () => {
    const api = fakeApi({ get: pending(), post: vi.fn(() => Promise.resolve(fixtureList())) });
    const root = show(client.Tile, tileProps({ api }));
    const input = root.querySelector<HTMLInputElement>('form input')!;
    input.value = 'Buy milk @dani';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.post).toHaveBeenCalledWith('/items', { list: 'week', title: 'Buy milk', assigneeHandle: 'dani' });
    expect(input.value).toBe('');
  });

  test('quick add without a handle sends no assignee, and an empty title sends nothing', async () => {
    const api = fakeApi({ get: pending(), post: vi.fn(() => Promise.resolve(fixtureList())) });
    const root = show(client.Tile, tileProps({ api }));
    const input = root.querySelector<HTMLInputElement>('form input')!;
    const form = root.querySelector('form')!;
    input.value = '  @dani ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.post).not.toHaveBeenCalled();
    input.value = 'Plain';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.post).toHaveBeenCalledWith('/items', { list: 'week', title: 'Plain' });
  });

  test('a failing done call shows an error and unticks; a 409 shows the hint instead', async () => {
    const post = vi.fn().mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new DashError('conflict', 'changed', { item: wire({ id: 'i3', title: 'Bins out' }) }));
    const root = show(client.Tile, tileProps({ api: fakeApi({ get: pending(), post }) }));
    root.querySelector<HTMLInputElement>('li[data-id="i3"] input')!.click();
    await settle();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Could not save');
    expect(root.querySelector('li[data-id="i3"]')?.classList.contains('done')).toBe(false);
    root.querySelector<HTMLInputElement>('li[data-id="i3"] input')!.click();
    await settle();
    expect(root.querySelector('[role=status]')?.textContent).toContain('Someone else changed');
  });

  test('groups with counts: overdue and today come first, counts come from the snapshot', () => {
    const root = show(client.Tile, tileProps());
    const heads = [...root.querySelectorAll('h4')].map((h) => h.textContent?.replace(/\s+/g, ' ').trim());
    expect(heads[0]).toBe('Overdue 1');
    expect(heads).toEqual(['Overdue 1', 'Today 1', 'This week 2', 'No date 1']);
    expect(root.querySelector('li[data-id="i1"]')?.classList.contains('overdue')).toBe(true);
  });

  test('view level and a non-owner see no controls but still the items', () => {
    for (const over of [{ level: 'view' as const }, { isOwner: false }]) {
      const root = show(client.Tile, tileProps(over));
      expect(root.querySelector('[data-edit]')).toBeNull();
      expect(root.querySelectorAll('li')).toHaveLength(4);
    }
  });

  test('a snapshot with an older rev than the one shown is ignored, a newer one applies', async () => {
    const target = document.body.appendChild(document.createElement('div'));
    const props = reactiveProps(tileProps());
    const instance = mount(client.Tile, { target, props });
    mounted.push(() => void unmount(instance));
    flushSync();
    expect(target.querySelector('li[data-id="i4"]')).toBeTruthy();
    props.data = { ...fixture, rev: fixture.rev - 1, items: fixture.items.slice(0, 1) };
    await tick();
    expect(target.querySelector('li[data-id="i4"]')).toBeTruthy();
    props.data = { ...fixture, rev: fixture.rev + 1, items: fixture.items.slice(0, 1) };
    await tick();
    expect(target.querySelector('li[data-id="i4"]')).toBeNull();
    props.data = { ...fixture, epoch: 'new-boot', rev: 0, items: fixture.items.slice(0, 2) }; // a restart wins even with a lower rev
    await tick();
    expect(target.querySelector('li[data-id="i2"]')).toBeTruthy();
  });

  test('a pushed snapshot where the ticked item is unchanged keeps the tick while the request runs; a changed item drops it', async () => {
    const post = vi.fn(() => new Promise<ItemList>(() => undefined)); // the request never settles
    const target = document.body.appendChild(document.createElement('div'));
    const props = reactiveProps(tileProps({ api: fakeApi({ get: pending(), post }) }));
    const instance = mount(client.Tile, { target, props });
    mounted.push(() => void unmount(instance));
    flushSync();
    target.querySelector<HTMLInputElement>('li[data-id="i3"] input')!.click();
    await settle();
    const done = () => target.querySelector('li[data-id="i3"]')?.classList.contains('done');
    expect(done()).toBe(true);
    props.data = { ...fixture, rev: fixture.rev + 1 }; // some other change: i3 is as before
    await settle();
    expect(done()).toBe(true);
    props.data = { ...fixture, rev: fixture.rev + 2, items: fixture.items.map((i) => (i.id === 'i3' ? { ...i, version: i.version + 1 } : i)) };
    await settle();
    expect(done()).toBe(false); // the item changed on the server: the snapshot is the truth
  });

  test('the owner sees private items from the items route; a push fetches the list again', async () => {
    const mine = fixtureList();
    const private1 = wire({ id: 'p1', title: 'Private errand', list: 'week', visibility: 'private', due: '2026-11-18T15:00:00.000Z' });
    const get = vi.fn((path: string) => Promise.resolve(path === '/users' ? [] : { ...mine, items: [...mine.items, private1] }));
    const target = document.body.appendChild(document.createElement('div'));
    const props = reactiveProps(tileProps({ api: fakeApi({ get }) }));
    const instance = mount(client.Tile, { target, props });
    mounted.push(() => void unmount(instance));
    flushSync();
    await settle();
    expect(target.querySelector('li[data-id="p1"]')).toBeTruthy(); // not in the snapshot
    const calls = () => get.mock.calls.filter(([p]) => p === '/items').length;
    expect(calls()).toBe(1);
    props.data = { ...fixture, rev: fixture.rev + 1 };
    await settle();
    expect(calls()).toBe(2);
  });

  test('a non-owner never calls the items route', async () => {
    const api = fakeApi();
    const root = show(client.Tile, tileProps({ api, isOwner: false }));
    await settle();
    expect(api.get).not.toHaveBeenCalled();
    expect(root.querySelector('li[data-id="i2"]')).toBeTruthy();
  });

  test('a 404 on tick (deleted by someone else) shows the conflict hint', async () => {
    const post = vi.fn(() => Promise.reject(new DashError('not_found', 'item not found')));
    const root = show(client.Tile, tileProps({ api: fakeApi({ get: pending(), post }) }));
    root.querySelector<HTMLInputElement>('li[data-id="i3"] input')!.click();
    await settle();
    expect(root.querySelector('[role=status]')?.textContent).toContain('Someone else changed');
    expect(root.querySelector('[role=alert]')).toBeNull();
  });

  test('groups use the zone of the snapshot, not the viewer zone', () => {
    const own = [...show(client.Tile, tileProps()).querySelectorAll('h4')].map((h) => h.textContent?.replace(/\s+/g, ' ').trim());
    const viewer = [...show(client.Tile, tileProps({ timeZone: 'Pacific/Kiritimati' })).querySelectorAll('h4')].map((h) => h.textContent?.replace(/\s+/g, ' ').trim());
    expect(viewer).toEqual(own);
  });

  test('at the minimum size a short flat list shows, without headers or quick add', () => {
    const root = show(client.Tile, tileProps({ size: { w: 2, h: 2 } }));
    expect(root.querySelectorAll('li')).toHaveLength(3);
    expect(root.querySelector('h4')).toBeNull();
    expect(root.querySelector('form')).toBeNull();
  });
});

describe('Detail', () => {
  test('409 refreshes the row and shows a hint', async () => {
    const milk = wire({ id: 'm1', title: 'Milk', version: 1 });
    const current = wire({ id: 'm1', title: 'Oat milk', version: 2, done: false });
    const post = vi.fn(() => Promise.reject(new DashError('conflict', 'changed', { item: current })));
    const root = show(client.Detail, detailProps(detailApi(itemList([milk]), { post }), { params: { list: 'week' } }));
    await settle();
    expect(root.querySelector('li[data-id="m1"] .label')?.textContent).toBe('Milk');
    root.querySelector<HTMLInputElement>('li[data-id="m1"] input[type=checkbox]')!.click();
    await settle();
    expect(post).toHaveBeenCalledWith('/items/m1/done', { version: 1, done: true });
    expect(root.querySelector('li[data-id="m1"] .label')?.textContent).toBe('Oat milk');
    expect(root.querySelector('[role=status]')?.textContent).toContain('Someone else changed');
    expect(root.querySelector('[role=alert]')).toBeNull();
  });

  test('tabs per list; the caller order from the server is applied; move down saves a new order', async () => {
    const items = [wire({ id: 'a', title: 'A' }), wire({ id: 'b', title: 'B' }), wire({ id: 'c', title: 'C' })];
    const put = vi.fn((_path: string, body: { ids: string[] }) => Promise.resolve(itemList(items, 5, { week: body.ids })));
    const root = show(client.Detail, detailProps(detailApi(itemList(items, 5, { week: ['c', 'a'] }), { put }), { params: { list: 'week' } }));
    await settle();
    expect([...root.querySelectorAll('[role=tab]')].map((e) => e.textContent)).toEqual(['Day', 'Week', 'Month', 'Deadline', 'Chores']);
    expect([...root.querySelectorAll('li .label')].map((e) => e.textContent)).toEqual(['C', 'A', 'B']);
    root.querySelector<HTMLElement>('li[data-id="c"] button[aria-label^="Move down"]')!.click();
    await settle();
    expect(put).toHaveBeenCalledWith('/order', { list: 'week', ids: ['a', 'c', 'b'] });
    expect([...root.querySelectorAll('li .label')].map((e) => e.textContent)).toEqual(['A', 'C', 'B']);
  });

  test('sub-items sit under their parent with progress; ticking the last one asks to tick the parent', async () => {
    const parent = wire({ id: 'p', title: 'Clean', progress: { done: 1, total: 2 } });
    const a = wire({ id: 'a', title: 'Windows', parentId: 'p', done: true });
    const b = wire({ id: 'b', title: 'Floors', parentId: 'p', version: 2 });
    const after = itemList([parent, a, { ...b, done: true, version: 3 }], 6);
    const post = vi.fn((path: string) => Promise.resolve(path === '/items/b/done' ? after : itemList([{ ...parent, done: true }, a, b], 7)));
    const root = show(client.Detail, detailProps(detailApi(itemList([parent, a, b]), { post }), { params: { list: 'week' } }));
    await settle();
    expect(root.querySelector('li[data-id="p"] .progress')?.textContent).toBe('1/2');
    expect([...root.querySelectorAll('li[data-id="p"] ul.subs li')].map((e) => e.getAttribute('data-id'))).toEqual(['a', 'b']);
    expect(root.querySelector('[role=group]')).toBeNull();
    root.querySelector<HTMLInputElement>('li[data-id="b"] input[type=checkbox]')!.click();
    await settle();
    expect(post).toHaveBeenCalledWith('/items/b/done', { version: 2, done: true });
    expect(root.querySelector('li[data-id="p"] [role=group]')?.textContent).toContain('Tick parent too?');
    byText(root, 'button', 'Yes').click();
    await settle();
    expect(post).toHaveBeenCalledWith('/items/p/done', { version: 1, done: true });
    expect(root.querySelector('[role=group]')).toBeNull();
  });

  test('the editor adds a sub-item to the parent', async () => {
    const parent = wire({ id: 'p', title: 'Clean' });
    const post = vi.fn(() => Promise.resolve(itemList([parent, wire({ id: 'n', title: 'Sink', parentId: 'p' })], 6)));
    const root = show(client.Detail, detailProps(detailApi(itemList([parent]), { post }), { params: { list: 'week' } }));
    await settle();
    root.querySelector<HTMLElement>('li[data-id="p"] button[aria-label^="Edit"]')!.click();
    await settle();
    byText(root, 'button', '+ sub-item').click();
    await settle();
    const input = root.querySelector<HTMLInputElement>('input[aria-label="Sub-item title"]')!;
    input.value = 'Sink';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    byText(root, 'button', 'Add').click();
    await settle();
    expect(post).toHaveBeenCalledWith('/items', { list: 'week', title: 'Sink', parentId: 'p' });
  });

  test('add item sends the editor values with the list, and no time zone', async () => {
    const post = vi.fn<(path: string, body: unknown) => Promise<ItemList>>(() => Promise.resolve(itemList([])));
    const root = show(client.Detail, detailProps(detailApi(itemList([]), { post }), { params: { list: 'week' } }));
    await settle();
    byText(root, 'button', 'Add item').click();
    await settle();
    const title = root.querySelector<HTMLInputElement>('form input[maxlength="200"]')!;
    title.value = 'Plan the trip';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(post).toHaveBeenCalledWith('/items', expect.objectContaining({ list: 'week', title: 'Plan the trip', assigneeId: null }));
    expect(post.mock.calls[0]?.[1]).not.toHaveProperty('timeZone');
    expect(post.mock.calls[0]?.[1]).not.toHaveProperty('due'); // untouched: the server's implicit due applies
    expect(root.querySelector('form')).toBeNull(); // editor closed
  });

  test('delete confirms first, then sends the version as a query option', async () => {
    const milk = wire({ id: 'm1', title: 'Milk', version: 3 });
    const del = vi.fn(() => Promise.resolve(itemList([])));
    const root = show(client.Detail, detailProps(detailApi(itemList([milk]), { delete: del }), { params: { list: 'week' } }));
    await settle();
    root.querySelector<HTMLElement>('li[data-id="m1"] button[aria-label^="Edit"]')!.click();
    await settle();
    byText(root, 'button', 'Delete').click();
    await settle();
    expect(del).not.toHaveBeenCalled();
    byText(root, 'button', 'Delete item?').click();
    await settle();
    expect(del).toHaveBeenCalledWith('/items/m1', { version: 3 });
  });

  test('404 on an item somebody deleted: the list reloads and the hint shows', async () => {
    const milk = wire({ id: 'm1', title: 'Milk' });
    const get = vi.fn()
      .mockImplementationOnce((path: string) => Promise.resolve(path === '/users' ? USERS : itemList([milk])))
      .mockImplementation((path: string) => Promise.resolve(path === '/users' ? USERS : itemList([])));
    const post = vi.fn(() => Promise.reject(new DashError('not_found', 'item not found')));
    const root = show(client.Detail, detailProps(fakeApi({ get, post }), { params: { list: 'week' } }));
    await settle();
    expect(root.querySelector('li[data-id="m1"]')).toBeTruthy();
    root.querySelector<HTMLInputElement>('li[data-id="m1"] input[type=checkbox]')!.click();
    await settle();
    expect(root.querySelector('li[data-id="m1"]')).toBeNull();
    expect(root.querySelector('[role=status]')?.textContent).toContain('Someone else changed');
  });

  test('a 409 on save keeps the editor open with the typed input and shows the current server values', async () => {
    const milk = wire({ id: 'm1', title: 'Milk', version: 1 });
    const current = wire({ id: 'm1', title: 'Oat milk', version: 2, note: 'from the market' });
    const patch = vi.fn()
      .mockImplementationOnce(() => Promise.reject(new DashError('conflict', 'changed', { item: current })))
      .mockImplementation(() => Promise.resolve(itemList([{ ...current, title: 'My milk', version: 3 }])));
    const root = show(client.Detail, detailProps(detailApi(itemList([milk]), { patch }), { params: { list: 'week' } }));
    await settle();
    root.querySelector<HTMLElement>('li[data-id="m1"] button[aria-label^="Edit"]')!.click();
    await settle();
    const title = root.querySelector<HTMLInputElement>('form input[maxlength="200"]')!;
    title.value = 'My milk';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    const form = root.querySelector('form')!;
    expect(form).toBeTruthy(); // still open
    expect(root.querySelector<HTMLInputElement>('form input[maxlength="200"]')!.value).toBe('My milk'); // input kept
    expect(form.querySelector('.conflict')?.textContent).toContain('Oat milk');
    expect(form.querySelector('.conflict')?.textContent).toContain('from the market');
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(patch).toHaveBeenLastCalledWith('/items/m1', expect.objectContaining({ version: 2, title: 'My milk' }));
    expect(root.querySelector('form')).toBeNull();
  });

  test('icon buttons are labelled through t()', async () => {
    const seen: string[] = [];
    const t = ((key: string, fallback: string) => (seen.push(key), fallback)) as typeof identityT;
    const root = show(client.Detail, detailProps(detailApi(itemList([])), { params: { list: 'week' }, t }));
    await settle();
    byText(root, 'button', 'Add item').click();
    await settle();
    expect(seen).toContain('m.todo.icon.todo');
    expect(root.querySelector('button[aria-label="todo"]')).toBeTruthy(); // the fallback is the key
  });

  test('on a shared page (not owner) the snapshot is shown read-only and no route is called', async () => {
    const api = fakeApi();
    const root = show(client.Detail, detailProps(api, { isOwner: false, params: { list: 'week' } }));
    await settle();
    expect(api.get).not.toHaveBeenCalled();
    expect(root.querySelector('li[data-id="i2"]')).toBeTruthy();
    expect(root.querySelector('[data-edit]')).toBeNull();
  });
});

describe('parseQuickAdd', () => {
  test('only @handle is understood, wherever it is', () => {
    expect(parseQuickAdd('Buy milk @Dani')).toEqual({ title: 'Buy milk', handle: 'dani' });
    expect(parseQuickAdd('@eli take bins out')).toEqual({ title: 'take bins out', handle: 'eli' });
    expect(parseQuickAdd('Pay rent !fri')).toEqual({ title: 'Pay rent !fri', handle: null });
    expect(parseQuickAdd('mail a@b.de now')).toEqual({ title: 'mail a@b.de now', handle: null });
  });
});
