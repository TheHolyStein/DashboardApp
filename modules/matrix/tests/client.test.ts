import { runClientContractSuite } from '@dash/module-kit/client';
import client from '../client/index.js';

runClientContractSuite(client, {
  moduleDir: import.meta.dirname + '/..',
  tileFixture: 'tile',
  // detailFixture: 'detail',   // fixtures/detail.json when the detail view needs different data than the tile
  // tileOnly: true,            // module without a Detail view
});

import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { identityT } from '@dash/ui';
import Tile from '../client/Tile.svelte';
import Detail from '../client/Detail.svelte';
import { newer, summarise } from '../client/model.js';
import type { ItemList, Snapshot, WireItem } from '../manifest.js';
import { loadFixture } from '@dash/module-kit/testing';

const snap = loadFixture<Snapshot>(import.meta.dirname + '/..', 'tile');
const item = (id: string, quadrant: WireItem['quadrant'], title: string, done = false): WireItem => ({
  id, quadrant, title, note: '', done, doneAt: null, createdAt: '2026-12-12T09:00:00.000Z',
});
const LIST: ItemList = {
  epoch: snap.epoch, rev: snap.rev, visibility: 'shared',
  items: [item('a', 'do', 'Fix tap'), item('b', 'schedule', 'Holiday'), item('c', 'do', 'Old', true)],
};
const base = { updatedAt: null, stale: false, settings: { visibility: 'shared' }, instanceId: 'i1', mode: 'day', locale: 'en', timeZone: 'UTC', t: identityT };
const apiOf = (over: Record<string, unknown> = {}) => ({
  get: vi.fn(() => Promise.resolve(LIST)), post: vi.fn(() => Promise.resolve(LIST)), put: vi.fn(), patch: vi.fn(() => Promise.resolve(LIST)), delete: vi.fn(() => Promise.resolve(LIST)), ...over,
});

describe('model', () => {
  it('summarise counts open items and picks the oldest', () => {
    expect(summarise(LIST.items).do).toEqual({ count: 1, top: 'Fix tap' });
    expect(summarise([]).drop).toEqual({ count: 0, top: null });
  });
  it('newer keeps the held list unless incoming is not older or the epoch changed', () => {
    expect(newer({ epoch: 'a', rev: 3 }, { epoch: 'a', rev: 2 }).rev).toBe(3);
    expect(newer({ epoch: 'a', rev: 3 }, { epoch: 'b', rev: 1 }).rev).toBe(1);
  });
});

describe('Tile', () => {
  it('shows counts and top items from the snapshot', () => {
    cleanup();
    const { container } = render(Tile, { ...base, data: snap, level: 'view', size: { w: 3, h: 3 }, isOwner: false, api: apiOf() } as never);
    expect(container.querySelectorAll('[data-quadrant]')).toHaveLength(4);
    expect(container.textContent).toContain('Fix the leaking tap');
  });
  it('private matrix: non-owner sees a notice, owner loads the list', async () => {
    cleanup();
    const hidden = { ...snap, visibility: 'private', hidden: true } as Snapshot;
    const api = apiOf();
    const a = render(Tile, { ...base, data: hidden, level: 'view', size: { w: 3, h: 3 }, isOwner: false, api } as never);
    expect(a.container.textContent).toContain('Private matrix.');
    expect(api.get).not.toHaveBeenCalled();
    cleanup();
    const b = render(Tile, { ...base, data: hidden, level: 'edit', size: { w: 3, h: 3 }, isOwner: true, api } as never);
    await waitFor(() => expect(b.container.textContent).toContain('Fix tap'));
  });
});

describe('Detail', () => {
  const props = (api: ReturnType<typeof apiOf>, over: Record<string, unknown> = {}) =>
    ({ ...base, data: snap, level: 'edit', isOwner: true, params: {}, close: vi.fn(), api, ...over }) as never;

  it('loads items, adds, moves and completes', async () => {
    cleanup();
    const api = apiOf();
    render(Detail, props(api));
    await screen.findByText('Fix tap');
    expect(screen.queryByText('Old', { selector: 's' })).not.toBeNull();
    await fireEvent.input(screen.getByLabelText('Title'), { target: { value: 'New one' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/items', { title: 'New one', note: '', quadrant: 'do' }));
    await fireEvent.change(screen.getAllByLabelText('Move to')[0]!, { target: { value: 'drop' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/items/a', { quadrant: 'drop' }));
    await fireEvent.click(screen.getAllByRole('button', { name: 'Done' })[0]!);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/items/a', { done: true }));
  });

  it('send to todo posts to the todo route; delete needs confirmation', async () => {
    cleanup();
    const api = apiOf();
    render(Detail, props(api));
    await screen.findByText('Fix tap');
    await fireEvent.click(screen.getAllByRole('button', { name: 'Send to todo list' })[0]!);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/items/a/todo', {}));
    await fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    expect(api.delete).not.toHaveBeenCalled();
    await fireEvent.click(await screen.findByRole('button', { name: 'Delete item?' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/items/a'));
  });

  it('viewer sees items without controls; private non-owner calls no route', async () => {
    cleanup();
    const api = apiOf();
    const v = render(Detail, props(api, { level: 'view' }));
    await screen.findByText('Fix tap');
    expect(v.container.querySelector('[data-edit]')).toBeNull();
    cleanup();
    const api2 = apiOf();
    render(Detail, props(api2, { data: { ...snap, hidden: true }, isOwner: false }));
    expect(screen.getByText('Private matrix.')).toBeTruthy();
    expect(api2.get).not.toHaveBeenCalled();
  });
});
