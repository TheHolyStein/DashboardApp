import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import { exampleTemplates } from '../client/examples.js';
import type { Snapshot } from '../server/types.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snap = loadFixture<Snapshot>(moduleDir, 'tile');
afterEach(() => cleanup());

function mkApi() {
  return {
    get: vi.fn(() => Promise.resolve(undefined)),
    post: vi.fn(() => Promise.resolve(undefined)),
    put: vi.fn(() => Promise.resolve(undefined)),
    patch: vi.fn(() => Promise.resolve(undefined)),
    delete: vi.fn(() => Promise.resolve(undefined)),
  };
}
const base = (api: ReturnType<typeof mkApi>, data: Snapshot | undefined, level: 'view' | 'edit' = 'edit') => ({
  data, updatedAt: null, stale: false, level, isOwner: true, t: identityT, locale: 'en', timeZone: 'UTC',
  api: api as unknown as ModuleApi, settings: {}, instanceId: 'i', mode: 'day', size: { w: 3, h: 2 }, openDetail: () => undefined,
  params: {}, close: () => undefined,
});

describe('examples', () => {
  it('offers three templates with items', () => {
    const ex = exampleTemplates(identityT);
    expect(ex).toHaveLength(3);
    expect(ex.every((e) => e.items.length > 2)).toBe(true);
  });
});

describe('Tile', () => {
  it('shows active run progress', () => {
    render(client.Tile, base(mkApi(), snap) as never);
    expect(screen.getByText('1/2')).toBeTruthy();
  });
  it('shows launcher buttons without runs and starts one', async () => {
    const api = mkApi();
    render(client.Tile, base(api, { ...snap, runs: [] }) as never);
    await fireEvent.click(screen.getByText('Weekend trip'));
    expect(api.post).toHaveBeenCalledWith('/templates/t1/start');
  });
});

describe('Detail', () => {
  it('ticks an item', async () => {
    const api = mkApi();
    render(client.Detail, base(api, snap) as never);
    await fireEvent.click(screen.getByLabelText('Charger'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/runs/r1/tick', { itemId: 'c', done: true }));
  });
  it('empty state adds the example templates', async () => {
    const api = mkApi();
    render(client.Detail, base(api, { templates: [], runs: [], history: [] }) as never);
    await fireEvent.click(screen.getByText('Add example templates'));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(3));
  });
  it('viewer cannot edit', () => {
    render(client.Detail, base(mkApi(), snap, 'view') as never);
    expect(screen.queryByText('Finish')).toBeNull();
    expect(screen.queryByText('New template')).toBeNull();
  });
});
