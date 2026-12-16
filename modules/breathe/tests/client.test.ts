import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import Tile from '../client/Tile.svelte';
import Detail from '../client/Detail.svelte';
import { settings as schema, type History, type Settings, type Snapshot, type Stats } from '../manifest.js';

runClientContractSuite(client, { moduleDir: import.meta.dirname + '/..', tileFixture: 'tile' });

const settings: Settings = schema.parse({ minutes: 1 });
const snap: Snapshot = { suggest: false, version: 1, day: '2026-03-04' };
const stats: Stats = { streak: 3, minutesWeek: 9, sessionsToday: 0 };
const hist: History = { stats, sessions: [{ id: 's1', at: '2026-03-04T10:00:00.000Z', seconds: 180, pattern: 'box' }] };

function stubApi() {
  const get = vi.fn((path: string) => Promise.resolve(path === '/stats' ? stats : hist));
  const post = vi.fn(() => Promise.resolve({ ...stats, streak: 4 }));
  return { get, post, api: { get, post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() } as unknown as ModuleApi };
}
const tileProps = (over: Partial<TileProps<Snapshot, Settings>> = {}): TileProps<Snapshot, Settings> => ({
  data: snap, updatedAt: null, stale: false, settings, level: 'view', size: { w: 2, h: 2 }, mode: 'day', api: stubApi().api,
  t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, instanceId: 'i1', openDetail: () => undefined, ...over,
});
const detailProps = (over: Partial<DetailProps<Snapshot, Settings>> = {}): DetailProps<Snapshot, Settings> => ({
  data: snap, updatedAt: null, stale: false, settings, level: 'view', mode: 'day', api: stubApi().api, t: identityT,
  locale: 'en', timeZone: 'UTC', isOwner: true, instanceId: 'i1', params: {}, close: () => undefined, ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-04T10:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Tile', () => {
  it('shows streak and opens the detail view, also at level view', async () => {
    const openDetail = vi.fn();
    render(Tile, { props: tileProps({ openDetail }) });
    await vi.advanceTimersByTimeAsync(10);
    expect(screen.getByText('3')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(openDetail).toHaveBeenCalled();
  });
  it('shows the break suggestion', () => {
    render(Tile, { props: tileProps({ data: { ...snap, suggest: true } }) });
    expect(screen.getByText('Break time: breathe?')).toBeTruthy();
  });
  it('shared page: no start button and no stats request', () => {
    const { api, get } = stubApi();
    render(Tile, { props: tileProps({ isOwner: false, api }) });
    expect(get).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });
});

describe('Detail', () => {
  it('runs a session, counts phases and posts it when the length has passed', async () => {
    const { api, post } = stubApi();
    render(Detail, { props: detailProps({ api }) });
    await tick();
    await fireEvent.click(screen.getByRole('radio', { name: /Box/ }));
    await fireEvent.click(screen.getByRole('button', { name: 'Begin' }));
    await tick();
    expect(screen.getByText('Breathe in')).toBeTruthy();
    vi.advanceTimersByTime(5000);
    await tick();
    expect(screen.getByText('Hold')).toBeTruthy();
    vi.advanceTimersByTime(56_000);
    await tick();
    await vi.advanceTimersByTimeAsync(10);
    expect(post).toHaveBeenCalledWith('/sessions', { pattern: 'box', seconds: 60 });
  });
  it('stopping early records nothing', async () => {
    const { api, post } = stubApi();
    render(Detail, { props: detailProps({ api }) });
    await fireEvent.click(screen.getByRole('button', { name: 'Begin' }));
    await tick();
    vi.advanceTimersByTime(3000);
    await fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    vi.advanceTimersByTime(120_000);
    await tick();
    expect(post).not.toHaveBeenCalled();
  });
  it('lists history; shared page loads none', async () => {
    const { api, get } = stubApi();
    render(Detail, { props: detailProps({ api }) });
    await vi.advanceTimersByTimeAsync(10);
    expect(screen.getAllByText('Box 4-4-4-4')).toHaveLength(2);
    cleanup();
    get.mockClear();
    render(Detail, { props: detailProps({ api, isOwner: false }) });
    expect(get).not.toHaveBeenCalled();
  });
});
