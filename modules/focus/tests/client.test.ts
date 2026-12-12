import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import Tile from '../client/Tile.svelte';
import Detail from '../client/Detail.svelte';
import { settings as settingsSchema, type Settings, type Snapshot, type Stats } from '../manifest.js';
import { IDLE_SNAPSHOT, accept, displaySec, fractionOf, mmss, phaseTotalSec, remainingSec } from '../client/timer.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const START = '2026-01-01T12:00:00.000Z';
const START_MS = Date.parse(START);
const MIN = 60_000;
const settings: Settings = settingsSchema.parse({});
const EPOCH = 'boot-1';

const running = (rev: number, over: Partial<Snapshot> = {}): Snapshot => ({
  epoch: EPOCH,
  rev,
  phase: 'work',
  endsAt: new Date(START_MS + 25 * MIN).toISOString(),
  pausedRemainingSec: null,
  completedToday: 0,
  round: 0,
  ...over,
});

/** A stub of the shell's api; `get` and `post` are kept as plain mocks so the tests can inspect them. */
function stubApi(over: { post?: () => Promise<Snapshot>; get?: () => Promise<Stats> } = {}) {
  const get = vi.fn(over.get ?? (() => Promise.resolve({ epoch: EPOCH, rev: 1, days: [] } satisfies Stats)));
  const post = vi.fn(over.post ?? (() => Promise.resolve(running(2))));
  const api = { get, post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() } as unknown as ModuleApi;
  return { api, get, post };
}

function tileProps(over: Partial<TileProps<Snapshot, Settings>> = {}): TileProps<Snapshot, Settings> {
  return {
    data: running(1),
    updatedAt: START,
    stale: false,
    settings,
    level: 'edit',
    size: { w: 2, h: 2 },
    mode: 'day',
    api: stubApi().api,
    t: identityT,
    locale: 'en',
    timeZone: 'UTC',
    isOwner: true,
    instanceId: 'i1',
    openDetail: () => undefined,
    ...over,
  };
}

function detailProps(over: Partial<DetailProps<Snapshot, Settings>> = {}): DetailProps<Snapshot, Settings> {
  return {
    data: running(1),
    updatedAt: START,
    stale: false,
    settings,
    level: 'edit',
    mode: 'day',
    api: stubApi().api,
    t: identityT,
    locale: 'en',
    timeZone: 'UTC',
    isOwner: true,
    instanceId: 'i1',
    params: {},
    close: () => undefined,
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(START));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('timer helpers', () => {
  it('remaining time rounds up and is 0 when idle', () => {
    expect(remainingSec(running(1), START_MS)).toBe(25 * 60);
    expect(remainingSec(running(1), START_MS + 500)).toBe(25 * 60); // half a second in: still 1500 left (rounded up)
    expect(remainingSec(running(1), START_MS + 25 * MIN + 1)).toBe(0);
    expect(remainingSec(IDLE_SNAPSHOT, START_MS)).toBe(0);
  });

  it('a paused phase reports its stored remainder', () => {
    expect(remainingSec({ ...running(1), endsAt: null, pausedRemainingSec: 90 }, START_MS + 10 * MIN)).toBe(90);
  });

  it('a long break is every multiple of longEvery after at least one round', () => {
    expect(phaseTotalSec({ ...running(1), phase: 'break', round: 4 }, settings)).toBe(15 * 60);
    expect(phaseTotalSec({ ...running(1), phase: 'break', round: 3 }, settings)).toBe(5 * 60);
    expect(phaseTotalSec({ ...running(1), phase: 'work', round: 4 }, settings)).toBe(25 * 60);
  });

  it('idle shows the next focus length and a full ring', () => {
    expect(displaySec(IDLE_SNAPSHOT, settings, START_MS)).toBe(25 * 60);
    expect(fractionOf(IDLE_SNAPSHOT, settings, START_MS)).toBe(1);
    expect(fractionOf(running(1), settings, START_MS + 12.5 * MIN)).toBeCloseTo(0.5, 3);
  });

  it('formats m:ss', () => {
    expect(mmss(1500)).toBe('25:00');
    expect(mmss(61)).toBe('1:01');
    expect(mmss(-4)).toBe('0:00');
  });

  it('accept ignores an older rev of the same epoch and takes a new epoch always', () => {
    const held = running(5);
    expect(accept(held, running(4))).toBe(held);
    expect(accept(held, running(5))).not.toBe(held);
    expect(accept(held, { ...running(1), epoch: 'boot-2' })).toMatchObject({ epoch: 'boot-2', rev: 1 });
  });
});

describe('Tile', () => {
  it('counts down locally from endsAt', async () => {
    render(Tile, { props: tileProps() });
    await tick(); // the countdown's effect registers its interval
    expect(screen.getByRole('img', { name: '25:00 left' })).toBeTruthy();
    vi.advanceTimersByTime(61_000);
    await tick();
    expect(screen.getByRole('img', { name: '23:59 left' })).toBeTruthy();
  });

  it('shows the paused remainder and offers resume', () => {
    render(Tile, { props: tileProps({ data: { ...running(3), endsAt: null, pausedRemainingSec: 600 } }) });
    expect(screen.getByRole('img', { name: '10:00 left' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
    expect(screen.getByText('Paused')).toBeTruthy();
  });

  it('posts the primary action and shows the server answer', async () => {
    const stub = stubApi({ post: () => Promise.resolve(running(2, { completedToday: 1 })) });
    render(Tile, { props: tileProps({ data: { ...running(1), endsAt: null, phase: 'idle', pausedRemainingSec: null }, api: stub.api }) });
    await fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(stub.post).toHaveBeenCalledWith('/action', { type: 'start' });
    await vi.waitFor(() => expect(screen.getByText('1')).toBeTruthy());
  });

  it('hides the control at view level and on a shared page', () => {
    const { unmount } = render(Tile, { props: tileProps({ level: 'view' }) });
    expect(document.querySelector('[data-edit]')).toBeNull();
    unmount();
    render(Tile, { props: tileProps({ isOwner: false }) });
    expect(document.querySelector('[data-edit]')).toBeNull();
  });
});

describe('Detail', () => {
  it('loads the 14-day series for the owner', async () => {
    const stub = stubApi();
    render(Detail, { props: detailProps({ api: stub.api }) });
    await vi.waitFor(() => expect(stub.get).toHaveBeenCalledWith('/stats', { days: 14 }));
  });

  it('does not call caller-scoped routes on a shared page', () => {
    const stub = stubApi();
    render(Detail, { props: detailProps({ api: stub.api, isOwner: false }) });
    expect(stub.get).not.toHaveBeenCalled();
    expect(document.querySelector('[data-edit]')).toBeNull();
  });

  it('skip posts the action and ignores an answer older than the held one', async () => {
    const stub = stubApi({ post: () => Promise.resolve(running(0)) }); // older than the held rev 1
    render(Detail, { props: detailProps({ api: stub.api }) });
    await fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(stub.post).toHaveBeenCalledWith('/action', { type: 'skip' });
    await vi.waitFor(() => expect(stub.post).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('img', { name: '25:00 left' })).toBeTruthy();
  });

  it('shows an error line when the action fails', async () => {
    const stub = stubApi({ post: () => Promise.reject(new Error('down')) });
    render(Detail, { props: detailProps({ api: stub.api }) });
    await fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Reset timer?' }));
    await vi.waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not save.'));
  });
});
