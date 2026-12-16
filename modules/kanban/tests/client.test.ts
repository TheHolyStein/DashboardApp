import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi, PageProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { KanbanSnapshot } from '../server/model.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snap = loadFixture<KanbanSnapshot>(moduleDir, 'tile');
afterEach(() => cleanup());

function props(level: 'view' | 'edit', post = vi.fn(() => Promise.resolve(snap))): PageProps<KanbanSnapshot> {
  const api = {
    get: vi.fn(() => Promise.resolve(snap)), post, put: vi.fn(), patch: vi.fn(() => Promise.resolve(snap)), delete: vi.fn(() => Promise.resolve(undefined)),
  } as unknown as ModuleApi;
  return {
    data: snap, updatedAt: null, stale: false, level, api, t: identityT, locale: 'en', timeZone: 'UTC', now: () => Date.parse('2026-12-16T10:00:00Z'),
    params: {}, navigate: () => undefined, users: [{ id: 'u1', name: 'Dana' }, { id: 'u2', name: 'Eli' }], me: 'u1', call: () => Promise.resolve(undefined),
  };
}

describe('Page', () => {
  it('shows columns, WIP warning and overdue cards', async () => {
    render(client.page!, props('edit'));
    expect(await screen.findByText('Pay rent')).toBeTruthy();
    expect(screen.getAllByText('Over the limit').length).toBe(1); // Doing holds 2 of 1
    expect(screen.getByText(/Overdue/)).toBeTruthy();
  });

  it('moves a card right with the button and posts the direction', async () => {
    const post = vi.fn(() => Promise.resolve(snap));
    const { container } = render(client.page!, props('edit', post));
    const btn = container.querySelector<HTMLButtonElement>('[data-card="k1"] [data-move="right"]')!;
    expect(btn.disabled).toBe(false);
    await fireEvent.click(btn);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/cards/k1/move', { dir: 'right' }));
  });

  it('disables moves at the edges and offers archive only in the last column', () => {
    const withDone: KanbanSnapshot = structuredClone(snap);
    withDone.boards[0]!.columns[2]!.cards.push({ id: 'k9', title: 'Done thing', notes: '', assigneeId: null, due: null, color: null });
    const p = props('edit');
    p.data = withDone;
    const { container } = render(client.page!, p);
    expect(container.querySelector<HTMLButtonElement>('[data-card="k1"] [data-move="left"]')!.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('[data-card="k1"] [data-move="up"]')!.disabled).toBe(true);
    expect(container.querySelector('[data-card="k1"] [data-action="archive"]')).toBeNull();
    expect(container.querySelector('[data-card="k9"] [data-action="archive"]')).not.toBeNull();
    expect(container.querySelector<HTMLButtonElement>('[data-card="k9"] [data-move="right"]')!.disabled).toBe(true);
  });

  it('saves a column limit typed into the number input and clears it', async () => {
    const patch = vi.fn(() => Promise.resolve(snap));
    const p = props('edit');
    (p.api as unknown as { patch: typeof patch }).patch = patch;
    const { container } = render(client.page!, p);
    await fireEvent.click(screen.getByText('Edit board'));
    const col = container.querySelector('[data-column="c1"]')!;
    const input = col.querySelector<HTMLInputElement>('input[type="number"]')!;
    await fireEvent.input(input, { target: { value: '3' } });
    await fireEvent.click(col.querySelector<HTMLButtonElement>('form.settings button[type="submit"]')!);
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/columns/c1', { name: 'To do', wip: 3 }));
    const doing = container.querySelector('[data-column="c2"]')!;
    await fireEvent.input(doing.querySelector<HTMLInputElement>('input[type="number"]')!, { target: { value: '' } });
    await fireEvent.click(doing.querySelector<HTMLButtonElement>('form.settings button[type="submit"]')!);
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/columns/c2', { name: 'Doing', wip: null }));
  });

  it('lists archived cards of the board and restores one', async () => {
    const post = vi.fn(() => Promise.resolve(snap));
    const p = props('edit', post);
    (p.api as unknown as { get: unknown }).get = vi.fn((path: string) =>
      Promise.resolve(path === '/archived' ? [{ id: 'a1', boardId: 'b1', title: 'Old job', archivedAt: '2026-12-01T00:00:00Z' }, { id: 'a2', boardId: 'other', title: 'Elsewhere', archivedAt: '2026-12-01T00:00:00Z' }] : snap));
    render(client.page!, p);
    await fireEvent.click(screen.getByText('Archived'));
    expect(await screen.findByText('Old job')).toBeTruthy();
    expect(screen.queryByText('Elsewhere')).toBeNull();
    await fireEvent.click(screen.getByText('Restore'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/cards/a1/restore'));
  });

  it('a viewer sees no edit controls', async () => {
    const { container } = render(client.page!, props('view'));
    expect(await screen.findByText('Pay rent')).toBeTruthy();
    expect(container.querySelectorAll('[data-edit]').length).toBe(0);
    expect(container.querySelector('[data-move]')).toBeNull();
  });
});
