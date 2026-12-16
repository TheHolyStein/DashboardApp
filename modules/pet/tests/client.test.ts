import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import Tile from '../client/Tile.svelte';
import Detail from '../client/Detail.svelte';
import type { Snapshot } from '../manifest.js';
import { logText, moodNow, statsNow, waitMinutes } from '../client/view.js';

runClientContractSuite(client, { moduleDir: import.meta.dirname + '/..', tileFixture: 'tile' });

const AT = '2026-12-12T09:00:00.000Z';
const AT_MS = Date.parse(AT);
const snap: Snapshot = {
  name: 'Pip',
  species: 'cat',
  bornAt: '2026-12-01T08:00:00.000Z',
  stats: { hunger: 80, happiness: 80, energy: 80 },
  at: AT,
  xp: 60,
  cooldowns: { feed: null, play: '2026-12-12T09:30:00.000Z', rest: null },
  log: [{ id: 'l1', at: AT, kind: 'feed', who: 'Dani' }, { id: 'l2', at: AT, kind: 'timer', who: null }],
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function stub(post = vi.fn(() => Promise.resolve(snap))) {
  const patch = vi.fn(() => Promise.resolve({ ...snap, name: 'Momo' }));
  const api = { get: vi.fn(), post, put: vi.fn(), patch, delete: vi.fn() } as unknown as ModuleApi;
  return { api, post, patch };
}

const tileProps = (over: Partial<TileProps<Snapshot>> = {}): TileProps<Snapshot> => ({
  data: snap, updatedAt: AT, stale: false, settings: {}, level: 'edit', size: { w: 3, h: 3 }, mode: 'day',
  api: stub().api, t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, instanceId: 'i1', openDetail: () => undefined, ...over,
});

describe('view helpers', () => {
  it('decays and derives mood and waits', () => {
    expect(statsNow(snap, AT_MS + 10 * 3_600_000).hunger).toBe(40);
    expect(moodNow(snap, AT_MS)).toBe('happy');
    expect(moodNow(snap, AT_MS + 14 * 3_600_000)).toBe('hungry');
    expect(waitMinutes(snap, 'play', AT_MS)).toBe(30);
    expect(waitMinutes(snap, 'feed', AT_MS)).toBe(0);
    expect(logText('timer', null, identityT)).toBe('A timer finished');
  });
});

describe('Tile', () => {
  it('shows bars and disables an action on cooldown', () => {
    vi.useFakeTimers();
    vi.setSystemTime(AT_MS);
    render(Tile, tileProps());
    expect(screen.getAllByRole('progressbar')).toHaveLength(3);
    expect((screen.getByRole<HTMLButtonElement>('button', { name: /Play/ })).disabled).toBe(true);
    expect((screen.getByRole<HTMLButtonElement>('button', { name: 'Feed' })).disabled).toBe(false);
  });

  it('posts the action', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(AT_MS);
    const { api, post } = stub();
    render(Tile, tileProps({ api }));
    await fireEvent.click(screen.getByRole('button', { name: 'Feed' }));
    expect(post).toHaveBeenCalledWith('/action', { type: 'feed' });
  });

  it('shows no actions for a viewer', () => {
    render(Tile, tileProps({ level: 'view' }));
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Detail', () => {
  it('lists the log and renames', async () => {
    const { api, patch } = stub();
    const props: DetailProps<Snapshot> = { ...tileProps({ api }), params: {}, close: () => undefined };
    render(Detail, props);
    expect(screen.getByText('Dani fed the pet')).toBeTruthy();
    expect(screen.getByText('A timer finished')).toBeTruthy();
    await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'Momo' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(patch).toHaveBeenCalledWith('/pet', { name: 'Momo', species: 'cat' });
  });
});
