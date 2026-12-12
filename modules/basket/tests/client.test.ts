import { readFileSync } from 'node:fs';
import type { Component } from 'svelte';
import { afterEach, describe, expect, test, vi, type Mock } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi, PageProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { BasketRow, BasketSnapshot, BasketView } from '../server/snapshot.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile', detailFixture: 'detail' });

const snap = loadFixture<BasketSnapshot>(moduleDir, 'tile');
const fixture = JSON.parse(readFileSync(moduleDir + '/tests/view.fixture.json', 'utf8')) as BasketView;
const marker = (rev = 1): BasketSnapshot => ({ rev, openManual: 0 });
afterEach(() => cleanup());

const row = (over: Partial<BasketRow> & { key: string; name: string }): BasketRow => ({
  qty: null, qtyMax: null, unit: null, category: 'other', done: false, doneBy: null, sources: [], createdBy: [], manualId: null, have: null, atHome: false, anyway: false, ...over,
});
const need = (key: string, name: string, groupId: string, qty: number | null = null) =>
  ({ key, name, qty, qtyMax: null, unit: null, category: null, groupId, groupTitle: groupId, groupDate: '2026-11-19', createdBy: 'u1' }) as BasketView['groups'][number]['needs'][number];

const base = (): BasketView => ({
  trip: { preset: 'thisWeek', fromDate: '2026-11-16', toDate: '2026-11-22' },
  groups: [
    { id: 'p1', title: 'Lasagne', date: '2026-11-19', on: true, createdBy: 'u1', needs: [need('p1:0', 'tomato', 'p1', 4), need('p1:1', 'pasta', 'p1', 1)] },
    { id: 'p2', title: 'Bread', date: '2026-11-20', on: true, createdBy: 'u2', needs: [need('p2:0', 'flour', 'p2', 1)] },
  ],
  rows: [
    row({ key: 'tomato', name: 'tomato', qty: 4, category: 'produce', sources: [{ groupId: 'p1', title: 'Lasagne' }], createdBy: ['u1'] }),
    row({ key: 'pasta', name: 'pasta', qty: 1, category: 'pantry', sources: [{ groupId: 'p1', title: 'Lasagne' }], createdBy: ['u1'] }),
    row({ key: 'flour', name: 'flour', qty: 1, category: 'pantry', sources: [{ groupId: 'p2', title: 'Bread' }], createdBy: ['u2'] }),
    row({ key: 'milk', name: 'milk', category: 'dairy', manualId: 'm1', createdBy: ['u2'] }),
    row({ key: 'soap', name: 'soap', category: 'weird' }),
  ],
  failed: [],
  pantryFailed: false,
});

type Get = (path: string, query?: unknown) => Promise<unknown>;
type Post = (path: string, body?: unknown) => Promise<unknown>;
interface Harness {
  server: { view: BasketView };
  api: { get: Mock<Get>; post: Mock<Post>; put: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
}
function harness(view: BasketView = base()): Harness {
  const server = { view };
  const api = {
    get: vi.fn<Get>(() => Promise.resolve(structuredClone(server.view))),
    post: vi.fn<Post>(() => Promise.resolve(undefined)),
    put: vi.fn(() => Promise.resolve(undefined)),
    delete: vi.fn(() => Promise.resolve(undefined)),
  };
  return { server, api };
}
const pageProps = (h: Harness, over: Partial<PageProps<BasketSnapshot>> = {}): PageProps<BasketSnapshot> => ({
  data: marker(), updatedAt: null, stale: false, level: 'edit', api: h.api as unknown as ModuleApi, t: identityT, locale: 'en', timeZone: 'UTC', now: () => Date.parse('2026-12-11T09:00:00Z'),
  params: {}, navigate: () => undefined, users: [{ id: 'u1', name: 'Dana' }, { id: 'u2', name: 'Eli' }], me: 'u1',
  call: () => Promise.resolve(undefined), ...over,
});
const Page = client.page as Component<PageProps<BasketSnapshot>>;
const loaded = async (): Promise<void> => void (await screen.findByText('tomato', { exact: false }));
const headings = (): string[] => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent.trim());

describe('basket page', () => {
  test('aisle view groups rows by category in the fixed order, unknown under Other', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await loaded();
    expect(headings()).toEqual(['Produce', 'Dairy', 'Pantry', 'Other']);
  });

  test('By recipe groups rows under their recipes, hand-added rows last', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'By recipe' }));
    expect(headings()).toEqual(['Lasagne', 'Bread', 'Added by hand']);
    await fireEvent.click(screen.getByRole('button', { name: 'By aisle' }));
    expect(headings()[0]).toBe('Produce');
  });

  test('rows show source titles and user chips', async () => {
    const h = harness();
    const { container } = render(Page, { props: pageProps(h) });
    await loaded();
    expect(container.textContent).toContain('Lasagne');
    expect(screen.getAllByText('Dana').length).toBeGreaterThan(0); // UserChip carries the name for screen readers
  });

  test('a recipe chip toggle posts /groups/:id/toggle and the totals follow the response', async () => {
    const h = harness();
    h.api.post.mockImplementation((path: string): Promise<unknown> => {
      if (path === '/groups/p1/toggle') {
        h.server.view = { ...h.server.view, groups: h.server.view.groups.map((g) => (g.id === 'p1' ? { ...g, on: false } : g)), rows: h.server.view.rows.filter((r) => r.key !== 'tomato' && r.key !== 'pasta') };
      }
      return Promise.resolve(undefined);
    });
    render(Page, { props: pageProps(h) });
    await loaded();
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Include Lasagne' }));
    expect(h.api.post).toHaveBeenCalledWith('/groups/p1/toggle', { on: false });
    await waitFor(() => expect(screen.queryByText('4 tomato')).toBeNull());
    expect(screen.getByText('1 flour')).toBeTruthy();
  });

  test('tapping a chip expands that recipe\'s needs', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await loaded();
    const chip = screen.getByRole('button', { name: /Bread/ });
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    await fireEvent.click(chip);
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('list', { name: 'Ingredients of Bread' }).textContent).toContain('flour');
  });

  test('a ticked row moves into the collapsed "In the basket (n)" section', async () => {
    const h = harness();
    h.api.post.mockImplementation((path: string): Promise<unknown> => {
      if (path === '/needs/toggle') h.server.view = { ...h.server.view, rows: h.server.view.rows.map((r) => (r.key === 'milk' ? { ...r, done: true } : r)) };
      return Promise.resolve(undefined);
    });
    render(Page, { props: pageProps(h) });
    await loaded();
    await fireEvent.click(screen.getByRole('checkbox', { name: 'milk' }));
    expect(h.api.post).toHaveBeenCalledWith('/needs/toggle', { key: 'milk', done: true, tz: 'UTC' });
    const fold = await screen.findByRole('button', { name: 'In the basket (1)' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('checkbox', { name: 'milk' })).toBeNull();
    await fireEvent.click(fold);
    expect((screen.getByRole<HTMLInputElement>('checkbox', { name: 'milk' })).checked).toBe(true);
  });

  test('a merged row key travels in the body, not the path', async () => {
    const h = harness(fixture);
    render(Page, { props: pageProps(h) });
    await fireEvent.click(await screen.findByRole('checkbox', { name: '250 g pasta sheets' }));
    expect(h.api.post).toHaveBeenCalledWith('/needs/toggle', { key: 'pasta sheets|mass', done: true, tz: 'UTC' });
  });

  test('AddItem posts /items on Enter and clears the field', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await loaded();
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Add item' });
    await fireEvent.input(input, { target: { value: '2 kg potatoes' } });
    await fireEvent.submit(input.closest('form')!);
    expect(h.api.post).toHaveBeenCalledWith('/items', { name: 'potatoes', qty: 2, unit: 'kg' });
    await waitFor(() => expect(input.value).toBe(''));
  });

  test('New trip asks first, then posts /trip/new', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'New trip' }));
    expect(h.api.post).not.toHaveBeenCalledWith('/trip/new');
    await fireEvent.click(screen.getByRole('button', { name: 'Yes, new trip' }));
    expect(h.api.post).toHaveBeenCalledWith('/trip/new');
  });

  test('the range picker calls PUT /trip', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(h.api.put).toHaveBeenCalledWith('/trip', { preset: 'nextWeek' });
  });

  test('a failed source shows the partial notice', async () => {
    const h = harness({ ...base(), failed: ['recipes'] });
    render(Page, { props: pageProps(h) });
    expect((await screen.findByRole('status')).textContent).toBe('Some sources could not be loaded');
  });

  test('two snapshot pushes with the same ticked key render one row', async () => {
    const ticked = (): BasketView => ({ ...base(), rows: base().rows.map((r) => (r.key === 'milk' ? { ...r, done: true } : r)) });
    const h = harness(ticked());
        const { rerender } = render(Page, { props: pageProps(h) });
    await loaded();
    await rerender(pageProps(h, { data: marker(2) }));
    await rerender(pageProps(h, { data: marker(3) }));
    await fireEvent.click(await screen.findByRole('button', { name: 'In the basket (1)' }));
    expect(screen.getAllByRole('checkbox', { name: 'milk' })).toHaveLength(1);
    expect(screen.getAllByText('milk')).toHaveLength(1);
  });

  test('a failed POST /items keeps the typed text and shows an error', async () => {
    const h = harness();
    h.api.post.mockImplementation(() => Promise.reject(new Error('offline')));
    render(Page, { props: pageProps(h) });
    await loaded();
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Add item' });
    await fireEvent.input(input, { target: { value: 'bananas' } });
    await fireEvent.submit(input.closest('form')!);
    expect((await screen.findAllByText('Could not add item')).length).toBe(1);
    expect(input.value).toBe('bananas');
  });

  test('the strip include toggle has a 44 px hit area wrapper', async () => {
    const h = harness();
    const { container } = render(Page, { props: pageProps(h) });
    await loaded();
    const box = container.querySelector('.chip .box');
    expect(box).toBeTruthy();
    expect(box!.contains(screen.getByRole('checkbox', { name: 'Include Lasagne' }))).toBe(true);
    const src = readFileSync(moduleDir + '/client/RecipeStrip.svelte', 'utf8');
    expect(src).toMatch(/\.box\s*\{[^}]*min-width: 44px;[^}]*min-height: 44px/);
  });

  test('an optimistic tick is not overwritten by a refresh already in flight', async () => {
    const h = harness();
    const { rerender } = render(Page, { props: pageProps(h) });
    await loaded();
    const stale = structuredClone(h.server.view);
    let release!: (v: BasketView) => void;
    h.api.get.mockImplementationOnce(() => new Promise<BasketView>((r) => (release = r)));
    h.api.post.mockImplementation(() => new Promise<never>(() => undefined)); // the server never answers
    await rerender(pageProps(h, { data: marker(2) })); // a snapshot starts a slow refresh
    await waitFor(() => expect(release).toBeTypeOf('function'));
    await fireEvent.click(screen.getByRole('checkbox', { name: 'milk' }));
    release(stale);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('checkbox', { name: 'milk' })).toBeNull(); // still ticked (moved to the basket)
  });

  test('New trip confirm moves focus to Yes and back to New trip on cancel', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await loaded();
    await fireEvent.click(screen.getByRole('button', { name: 'New trip' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Yes, new trip' })));
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'New trip' })));
  });

  test('a new snapshot makes the page ask for its own view again', async () => {
    const h = harness();
    const { rerender } = render(Page, { props: pageProps(h) });
    await loaded();
    const before = h.api.get.mock.calls.length;
    await rerender(pageProps(h, { data: marker(2) }));
    await waitFor(() => expect(h.api.get.mock.calls.length).toBeGreaterThan(before));
    expect(h.api.get).toHaveBeenCalledWith('/view', { tz: 'UTC' });
  });

  test('view level hides editing controls', async () => {
    const h = harness();
    render(Page, { props: pageProps(h, { level: 'view' }) });
    await loaded();
    expect(screen.queryByRole('textbox', { name: 'Add item' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New trip' })).toBeNull();
  });
});

describe('api paths', () => {
  test('no api path contains ? or an encoded separator', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await loaded();
    await fireEvent.click(screen.getByRole('checkbox', { name: 'milk' }));
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Include Lasagne' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Add item' });
    await fireEvent.input(input, { target: { value: 'eggs' } });
    await fireEvent.submit(input.closest('form')!);
    await fireEvent.click(screen.getByRole('button', { name: /Remove milk/ }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Sure?' }));
    await waitFor(() => expect(h.api.delete).toHaveBeenCalled());
    const paths = [...h.api.get.mock.calls, ...h.api.post.mock.calls, ...h.api.put.mock.calls, ...h.api.delete.mock.calls].map((c) => String(c[0]));
    expect(paths.length).toBeGreaterThan(4);
    for (const path of paths) expect(path).not.toMatch(/\?|%2f|%2e|%5c/i);
  });
});

describe('basket and the pantry', () => {
  const withHome = (): BasketView => {
    const v = base();
    v.rows = [
      row({ key: 'flour', name: 'flour', qty: 400, unit: 'g', category: 'pantry', have: { qty: 200, unit: 'g' }, sources: [{ groupId: 'p2', title: 'Bread' }] }),
      row({ key: 'salt', name: 'salt', qty: 2, category: 'spices', have: { qty: null, unit: null }, atHome: true }),
      row({ key: 'milk', name: 'milk', category: 'dairy', done: true }),
    ];
    return v;
  };

  test('a partly covered row says what is at home; covered rows sit in a collapsed "At home" section', async () => {
    const h = harness(withHome());
    render(Page, { props: pageProps(h) });
    expect((await screen.findByRole('checkbox', { name: '400 g flour' })).closest('.row')!.textContent).toContain('have 200 g');
    expect(screen.queryByRole('checkbox', { name: '2 salt' })).toBeNull();
    const fold = screen.getByRole('button', { name: 'At home (1)' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    await fireEvent.click(fold);
    expect(screen.getByRole('checkbox', { name: '2 salt' }).closest('.row')!.textContent).toContain('have some at home');
  });

  test('"Buy anyway" posts the key in the body and the row comes back to the list', async () => {
    const h = harness(withHome());
    h.api.post.mockImplementation((path: string): Promise<unknown> => {
      if (path === '/anyway') h.server.view = { ...h.server.view, rows: h.server.view.rows.map((r) => (r.key === 'salt' ? { ...r, atHome: false, anyway: true } : r)) };
      return Promise.resolve(undefined);
    });
    render(Page, { props: pageProps(h) });
    await fireEvent.click(await screen.findByRole('button', { name: 'At home (1)' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Buy anyway' }));
    expect(h.api.post).toHaveBeenCalledWith('/anyway', { key: 'salt', on: true });
    expect((await screen.findByRole('button', { name: 'Buy anyway' })).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: /^At home/ })).toBeNull();
  });

  test('"Put ticked into pantry" calls the pantry bulk route, and only on success clears those rows in the basket', async () => {
    const h = harness(withHome());
    const call = vi.fn(() => Promise.resolve({ count: 1 }));
    render(Page, { props: pageProps(h, { call }) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Put ticked into pantry (1)' }));
    expect(call).toHaveBeenCalledWith('POST', '/api/m/pantry/items/bulk', { items: [{ name: 'milk', qty: null, unit: null }] });
    await waitFor(() => expect(h.api.post).toHaveBeenCalledWith('/pantry/clear', { keys: ['milk'], tz: 'UTC' }));
  });

  test('a refused pantry write (403) keeps the ticks, never calls clear, and says why', async () => {
    const h = harness(withHome());
    const call = vi.fn(() => Promise.reject(Object.assign(new Error('forbidden'), { code: 'forbidden', status: 403 })));
    render(Page, { props: pageProps(h, { call }) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Put ticked into pantry (1)' }));
    expect((await screen.findByRole('alert')).textContent).toContain('pantry');
    expect(h.api.post).not.toHaveBeenCalledWith('/pantry/clear', expect.anything());
    expect(screen.getByRole('button', { name: 'Put ticked into pantry (1)' })).toBeTruthy(); // still ticked
  });

  test('no ticked rows, no button; a view-level user has neither button', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await loaded();
    expect(screen.queryByRole('button', { name: /Put ticked/ })).toBeNull();
    cleanup();
    render(Page, { props: pageProps(harness(withHome()), { level: 'view' }) });
    await screen.findByRole('checkbox', { name: '400 g flour' });
    expect(screen.queryByRole('button', { name: /Put ticked/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Buy anyway' })).toBeNull();
  });

  test('a failed pantry shows a small note', async () => {
    const h = harness({ ...base(), pantryFailed: true });
    render(Page, { props: pageProps(h) });
    expect(await screen.findByText(/pantry could not be loaded/)).toBeTruthy();
  });
});

describe('basket tile', () => {
  test('shows the open item count from the viewer\'s own view', async () => {
    const Tile = client.Tile as unknown as Component<Record<string, unknown>>;
    const { container } = render(Tile, {
      props: { data: snap, updatedAt: null, stale: false, level: 'view', t: identityT, locale: 'en', timeZone: 'UTC', api: { get: () => Promise.resolve(fixture) }, settings: {}, instanceId: 'i', size: { w: 3, h: 2 }, mode: 'day', isOwner: true, openDetail: () => undefined },
    });
    await waitFor(() => expect(container.querySelector('[data-value]')!.textContent).toBe('1'));
  });

  test('a page never renders the pushed snapshot, only its own view', () => {
    const h = harness();
    h.api.get.mockImplementation(() => new Promise<never>(() => undefined));
    render(Page, { props: pageProps(h, { data: { rev: 1, openManual: 0, groups: [{ title: 'Leaked' }] } as unknown as BasketSnapshot }) });
    expect(screen.queryByText('Leaked')).toBeNull();
    expect(screen.getByText('Loading')).toBeTruthy();
  });
});
