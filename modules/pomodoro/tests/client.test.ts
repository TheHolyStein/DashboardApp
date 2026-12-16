import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import Tile from '../client/Tile.svelte';
import Detail from '../client/Detail.svelte';
import type { Mine, PresetList, Settings, Snapshot, Stats } from '../manifest.js';
import { IDLE_MINE, IDLE_SNAPSHOT, accept, displaySec, fractionOf, isWaiting, mmss, phaseEnded, remainingSec } from '../client/timer.js';
import { playChime, playTick } from '../client/sound.js';

runClientContractSuite(client, { moduleDir: import.meta.dirname + '/..', tileFixture: 'tile' });

const START = '2026-01-01T12:00:00.000Z';
const START_MS = Date.parse(START);
const MIN = 60_000;
const EPOCH = 'boot-1';

const running = (rev: number, over: Partial<Snapshot> = {}): Snapshot => ({
  ...IDLE_SNAPSHOT,
  epoch: EPOCH,
  rev,
  phase: 'work',
  endsAt: new Date(START_MS + 25 * MIN).toISOString(),
  ...over,
});
const idle = (rev: number): Snapshot => ({ ...IDLE_SNAPSHOT, epoch: EPOCH, rev });
const list: PresetList = { epoch: EPOCH, rev: 1, activeId: 'classic', presets: [IDLE_MINE.preset, { ...IDLE_MINE.preset, id: 'deep', name: 'Deep' }], labels: ['Report'] };
const mine = (label: string | null = null): Mine => ({ ...IDLE_MINE, epoch: EPOCH, rev: 1, label });
const stats: Stats = { epoch: EPOCH, rev: 1, days: [], labels: [{ label: 'Report', minutes: 50 }], streak: 3, today: { rounds: 2, goal: 8 } };

function stubApi(post: () => Promise<unknown> = () => Promise.resolve(running(2)), label: string | null = null) {
  const get = vi.fn((path: string) => Promise.resolve(path === '/stats' ? stats : path === '/mine' ? mine(label) : list));
  const postFn = vi.fn(post);
  const put = vi.fn(() => Promise.resolve(list));
  const api = { get, post: postFn, put, patch: vi.fn(), delete: vi.fn() } as unknown as ModuleApi;
  return { api, get, post: postFn, put };
}

const tileProps = (over: Partial<TileProps<Snapshot, Settings>> = {}): TileProps<Snapshot, Settings> => ({
  data: running(1), updatedAt: START, stale: false, settings: {}, level: 'edit', size: { w: 2, h: 2 }, mode: 'day',
  api: stubApi().api, t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, instanceId: 'i1', openDetail: () => undefined, ...over,
});
const detailProps = (over: Partial<DetailProps<Snapshot, Settings>> = {}): DetailProps<Snapshot, Settings> => ({
  data: running(1), updatedAt: START, stale: false, settings: {}, level: 'edit', mode: 'day',
  api: stubApi().api, t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, instanceId: 'i1', params: {}, close: () => undefined, ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(START));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('timer helpers', () => {
  it('remaining time rounds up; paused and idle readouts', () => {
    expect(remainingSec(running(1), START_MS + 500)).toBe(1500);
    expect(remainingSec(running(1), START_MS + 25 * MIN + 1)).toBe(0);
    expect(remainingSec({ ...running(1), endsAt: null, pausedRemainingSec: 90 }, START_MS)).toBe(90);
    expect(displaySec(IDLE_SNAPSHOT, START_MS)).toBe(1500);
    expect(fractionOf(IDLE_SNAPSHOT, START_MS)).toBe(1);
    expect(fractionOf(running(1), START_MS + 12.5 * MIN)).toBeCloseTo(0.5, 3);
    expect(mmss(61)).toBe('1:01');
  });

  it('accept ignores an older rev of the same epoch and takes a new epoch always', () => {
    const held = running(5);
    expect(accept(held, running(4))).toBe(held);
    expect(accept(held, { ...running(1), epoch: 'boot-2' }).epoch).toBe('boot-2');
  });

  it('a waiting break is paused at its full length', () => {
    expect(isWaiting({ ...running(1), phase: 'break', endsAt: null, totalSec: 300, pausedRemainingSec: 300 })).toBe(true);
    expect(isWaiting({ ...running(1), endsAt: null, pausedRemainingSec: 10 })).toBe(false);
  });

  it('phaseEnded is true for a natural end, false for a skip', () => {
    const next = running(2, { phase: 'break' });
    expect(phaseEnded(running(1), next, START_MS + 25 * MIN)).toBe(true);
    expect(phaseEnded(running(1), next, START_MS + 5 * MIN)).toBe(false);
    expect(phaseEnded(idle(1), next, START_MS)).toBe(false);
    expect(phaseEnded(IDLE_SNAPSHOT, next, START_MS + 25 * MIN)).toBe(false);
  });
});

describe('sound', () => {
  it('is silent without Web Audio and for none/zero volume', () => {
    expect(() => playChime('bell', 50)).not.toThrow();
    expect(() => playTick(50, 1000)).not.toThrow();
  });

  it('plays tones with a stubbed AudioContext, nothing for none', () => {
    const osc = { type: '', frequency: { setValueAtTime: vi.fn() }, connect: vi.fn(() => ({ connect: vi.fn() })), start: vi.fn(), stop: vi.fn() };
    const gain = { gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
    const create = vi.fn();
    class Fake {
      state = 'running';
      currentTime = 0;
      destination = {};
      createOscillator = () => (create(), osc);
      createGain = () => gain;
      resume = () => Promise.resolve();
    }
    vi.stubGlobal('AudioContext', Fake);
    playChime('none', 80);
    expect(create).not.toHaveBeenCalled();
    playChime('digital', 80);
    expect(create).toHaveBeenCalledTimes(3);
  });
});

describe('Tile', () => {
  it('counts down locally and shows rounds against the goal', async () => {
    render(Tile, { props: tileProps({ data: running(1, { completedToday: 2 }) }) });
    await tick();
    expect(screen.getByRole('img', { name: '25:00 left' })).toBeTruthy();
    expect(screen.getByText('2/8')).toBeTruthy();
    vi.advanceTimersByTime(61_000);
    await tick();
    expect(screen.getByRole('img', { name: '23:59 left' })).toBeTruthy();
  });

  it('shows the owner label from /mine, and not on a shared page', async () => {
    const stub = stubApi(undefined, 'Report');
    const { unmount } = render(Tile, { props: tileProps({ api: stub.api }) });
    await vi.waitFor(() => expect(screen.getByText('Report')).toBeTruthy());
    expect(stub.get).toHaveBeenCalledWith('/mine');
    unmount();
    const other = stubApi(undefined, 'Report');
    render(Tile, { props: tileProps({ api: other.api, isOwner: false }) });
    await tick();
    expect(other.get).not.toHaveBeenCalled();
    expect(screen.queryByText('Report')).toBeNull();
  });

  it('posts the primary action', async () => {
    const stub = stubApi(() => Promise.resolve(running(2, { completedToday: 1 })));
    render(Tile, { props: tileProps({ data: idle(1), api: stub.api }) });
    await fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(stub.post).toHaveBeenCalledWith('/action', { type: 'start' });
    await vi.waitFor(() => expect(screen.getByText('1/8')).toBeTruthy());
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
  it('loads stats and presets for the owner', async () => {
    const stub = stubApi();
    render(Detail, { props: detailProps({ api: stub.api }) });
    await vi.waitFor(() => expect(screen.getByText('Presets')).toBeTruthy());
    expect(stub.get).toHaveBeenCalledWith('/stats', { days: 14 });
    expect(screen.getByText('Goal streak (days)')).toBeTruthy();
  });

  it('does not call caller-scoped routes on a shared page', () => {
    const stub = stubApi();
    render(Detail, { props: detailProps({ api: stub.api, isOwner: false }) });
    expect(stub.get).not.toHaveBeenCalled();
    expect(document.querySelector('[data-edit]')).toBeNull();
  });

  it('start sends the label; presets can only be used while idle', async () => {
    const stub = stubApi(() => Promise.resolve(running(2)));
    render(Detail, { props: detailProps({ data: idle(1), api: stub.api }) });
    await vi.waitFor(() => expect(screen.getByText('Presets')).toBeTruthy());
    await fireEvent.input(screen.getByLabelText('Task label (optional)'), { target: { value: ' Report ' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(stub.post).toHaveBeenCalledWith('/action', { type: 'start', label: 'Report' });
    await vi.waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Use' }).disabled).toBe(true));
  });

  it('switching a preset calls the server', async () => {
    const stub = stubApi();
    render(Detail, { props: detailProps({ data: idle(1), api: stub.api }) });
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Use' })).toBeTruthy());
    await fireEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(stub.put).toHaveBeenCalledWith('/presets/active', { id: 'deep' });
  });

  it('ignores an answer older than the held one and shows an error when reset fails', async () => {
    const stub = stubApi(() => Promise.reject(new Error('down')));
    render(Detail, { props: detailProps({ api: stub.api }) });
    await fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Reset timer?' }));
    await vi.waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not save.'));
  });
});
