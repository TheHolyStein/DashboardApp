import type { Component } from 'svelte';
import { afterEach, describe, expect, test, vi, type Mock } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import type { ModuleApi, PageProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { PantryItem, PantrySnapshot, PantryView } from '../server/snapshot.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile', detailFixture: 'detail' });
afterEach(() => cleanup());

const item = (over: Partial<PantryItem> & { id: string; name: string }): PantryItem => ({
  qty: null, unit: null, category: 'other', bestBefore: null, expired: false, updatedBy: null, updatedAt: '2026-11-18T09:00:00.000Z', ...over,
});
const base = (): PantryView => ({
  today: '2026-11-18',
  items: [
    item({ id: 'a', name: 'Flour', qty: 500, unit: 'g', category: 'pantry', updatedBy: 'u1' }),
    item({ id: 'b', name: 'Milk', qty: 1, unit: 'l', category: 'dairy', bestBefore: '2026-11-10', expired: true }),
    item({ id: 'c', name: 'Soap' }),
  ],
});

type Get = (path: string, query?: unknown) => Promise<unknown>;
type Call = (path: string, body?: unknown) => Promise<unknown>;
function harness(view: PantryView = base()) {
  const server = { view };
  const api = {
    get: vi.fn<Get>(() => Promise.resolve(structuredClone(server.view))),
    post: vi.fn<Call>(() => Promise.resolve(undefined)),
    patch: vi.fn<Call>(() => Promise.resolve(undefined)),
    put: vi.fn(() => Promise.resolve(undefined)),
    delete: vi.fn<(path: string) => Promise<unknown>>(() => Promise.resolve(undefined)),
  };
  return { server, api };
}
type Harness = ReturnType<typeof harness>;
const pageProps = (h: Harness, over: Partial<PageProps<PantrySnapshot>> = {}): PageProps<PantrySnapshot> => ({
  data: { rev: 1, count: 3, expired: 1 }, updatedAt: null, stale: false, level: 'edit', api: h.api as unknown as ModuleApi, t: identityT, locale: 'en',
  timeZone: 'UTC', now: () => Date.parse('2026-11-18T09:00:00Z'), params: {}, navigate: () => undefined,
  users: [{ id: 'u1', name: 'Dana' }], me: 'u1', call: () => Promise.resolve(undefined), ...over,
});
const Page = client.page as Component<PageProps<PantrySnapshot>>;
const headings = (): string[] => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent.trim());
const get = (mock: Mock<Get>) => mock;

describe('pantry page', () => {
  test('groups by aisle, shows quantity, best-before warning and the author chip', async () => {
    const h = harness();
    const { container } = render(Page, { props: pageProps(h) });
    await screen.findByText('500 g Flour');
    expect(headings()).toEqual(['Dairy', 'Pantry', 'Other']);
    expect(container.textContent).toContain('Past best-before 2026-11-10');
    expect(screen.getAllByText('Dana').length).toBeGreaterThan(0);
    expect(get(h.api.get)).toHaveBeenCalledWith('/items', { tz: 'UTC' });
  });

  test('the + and - buttons post an adjust with a unit-sized step and no query string', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await fireEvent.click(await screen.findByRole('button', { name: 'More Flour' }));
    expect(h.api.post).toHaveBeenCalledWith('/items/a/adjust', { delta: 100 });
    await fireEvent.click(screen.getByRole('button', { name: 'Less Milk' }));
    expect(h.api.post).toHaveBeenCalledWith('/items/b/adjust', { delta: -0.5 });
  });

  test('add parses the line like the basket does', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await fireEvent.input(await screen.findByLabelText('Add item'), { target: { value: '2 kg potatoes' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(h.api.post).toHaveBeenCalledWith('/items', { name: 'potatoes', qty: 2, unit: 'kg', bestBefore: null }));
  });

  test('a failed add keeps the typed text and says so', async () => {
    const h = harness();
    h.api.post.mockRejectedValueOnce(new Error('down'));
    render(Page, { props: pageProps(h) });
    const input = await screen.findByLabelText<HTMLInputElement>('Add item');
    await fireEvent.input(input, { target: { value: 'rice' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText('Could not add item');
    expect(input.value).toBe('rice');
  });

  test('inline edit patches the item and closes', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Edit Flour' }));
    const qty = screen.getByLabelText<HTMLInputElement>('Quantity');
    await fireEvent.input(qty, { target: { value: '750' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.api.patch).toHaveBeenCalledWith('/items/a', { name: 'Flour', qty: 750, unit: 'g', bestBefore: null }));
    await waitFor(() => expect(screen.queryByLabelText('Quantity')).toBeNull());
  });

  test('delete removes the row; a view-level user gets no edit controls', async () => {
    const h = harness();
    render(Page, { props: pageProps(h) });
    await fireEvent.click(await screen.findByRole('button', { name: 'Remove Soap' }));
    expect(h.api.delete).not.toHaveBeenCalled();
    await fireEvent.click(await screen.findByRole('button', { name: 'Sure?' }));
    expect(h.api.delete).toHaveBeenCalledWith('/items/c');
    cleanup();
    render(Page, { props: pageProps(harness(), { level: 'view' }) });
    await screen.findByText('500 g Flour');
    expect(screen.queryByRole('button', { name: 'More Flour' })).toBeNull();
    expect(screen.queryByLabelText('Add item')).toBeNull();
  });

  test('refetches when the change marker moves', async () => {
    const h = harness();
    const { rerender } = render(Page, { props: pageProps(h) });
    await screen.findByText('500 g Flour');
    h.server.view = { ...h.server.view, items: [item({ id: 'z', name: 'Honey' })] };
    await rerender(pageProps(h, { data: { rev: 2, count: 1, expired: 0 } }));
    await screen.findByText('Honey');
  });
});
