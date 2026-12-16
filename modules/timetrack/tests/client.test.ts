import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import Tile from '../client/Tile.svelte';
import Detail from '../client/Detail.svelte';
import { projectTotals, totalPoints } from '../client/chart.js';
import { accept, hm, hms, todayMs } from '../client/format.js';
import type { Overview, Snapshot, State } from '../manifest.js';

runClientContractSuite(client, { moduleDir: import.meta.dirname + '/..', tileFixture: 'tile' });

const START = '2026-01-01T10:00:00.000Z';
const snap = (rev: number, running = true): Snapshot => ({ epoch: 'e', rev, running });
const state = (rev: number, over: Partial<State> = {}): State => ({
  epoch: 'e',
  rev,
  dayStart: '2026-01-01T00:00:00.000Z',
  todayDoneMs: 3_600_000,
  running: { entryId: 'e1', projectId: 'p1', startedAt: '2026-01-01T09:00:00.000Z' },
  lastProjectId: 'p1',
  projects: [{ id: 'p1', name: 'Alpha', color: 'accent', archived: false }],
  ...over,
});
const overview: Overview = {
  asOf: START,
  projects: [{ id: 'p1', name: 'Alpha', color: 'accent', archived: false }],
  entries: [{ id: 'e1', projectId: 'p1', start: '2026-01-01T09:00:00.000Z', end: null, startLocal: '2026-01-01T09:00', endLocal: null, note: '' }],
  today: { p1: 7_200_000 },
  week: { p1: 7_200_000 },
  days: [{ date: '2026-01-01', ms: { p1: 7_200_000 } }],
  todayTotal: 7_200_000,
  weekTotal: 7_200_000,
};

function stubApi(post: () => Promise<unknown> = () => Promise.resolve(state(2, { running: null })), current: State = state(1)) {
  const get = vi.fn((path: string) => Promise.resolve(path === '/state' ? current : overview));
  const postFn = vi.fn(post);
  const del = vi.fn(() => Promise.resolve(undefined));
  const patch = vi.fn(() => Promise.resolve(undefined));
  const api = { get, post: postFn, put: vi.fn(), patch, delete: del } as unknown as ModuleApi;
  return { api, get, post: postFn, del, patch };
}
const tileProps = (over: Partial<TileProps<Snapshot>> = {}): TileProps<Snapshot> => ({
  data: snap(1), updatedAt: START, stale: false, settings: {}, level: 'edit', size: { w: 2, h: 2 }, mode: 'day',
  api: stubApi().api, t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, instanceId: 'i1', openDetail: () => undefined, ...over,
});
const detailProps = (over: Partial<DetailProps<Snapshot>> = {}): DetailProps<Snapshot> => ({
  data: snap(1), updatedAt: START, stale: false, settings: {}, level: 'edit', mode: 'day',
  api: stubApi().api, t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, instanceId: 'i1', params: {}, close: () => undefined, ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(START));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('helpers', () => {
  it('formats and totals', () => {
    expect(hms(3_725_000)).toBe('1:02:05');
    expect(hm(3_725_000)).toBe('1:02');
    expect(todayMs(state(1), Date.parse(START))).toBe(3_600_000 + 3_600_000);
    // a timer started yesterday only counts from the start of today
    expect(todayMs(state(1, { running: { entryId: 'x', projectId: 'p1', startedAt: '2025-12-31T22:00:00.000Z' } }), Date.parse(START))).toBe(3_600_000 + 10 * 3_600_000);
  });
  it('accept keeps the newest', () => {
    const held = state(5);
    expect(accept(held, state(4))).toBe(held);
    expect(accept(held, { ...state(1), epoch: 'f' }).epoch).toBe('f');
  });
  it('chart points are true daily totals and project totals are per project', () => {
    const days = [
      { date: '2026-01-01', ms: { a: 3_600_000, b: 7_200_000 } },
      { date: '2026-01-02', ms: { a: 1_800_000 } },
    ];
    expect(totalPoints(days).map((p) => p[1])).toEqual([3, 0.5]);
    expect(projectTotals(days)).toEqual([{ id: 'b', ms: 7_200_000 }, { id: 'a', ms: 5_400_000 }]);
  });
});

describe('Tile', () => {
  it('counts up from the start time', async () => {
    render(Tile, { props: tileProps() });
    await vi.waitFor(() => expect(screen.getByText('1:00:00')).toBeTruthy());
    vi.advanceTimersByTime(61_000);
    await tick();
    expect(screen.getByText('1:01:01')).toBeTruthy();
  });
  it('stop posts and shows the answer', async () => {
    const stub = stubApi();
    render(Tile, { props: tileProps({ api: stub.api }) });
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy());
    await fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(stub.post).toHaveBeenCalledWith('/timer/stop');
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Start Alpha' })).toBeTruthy());
  });
  it('idle start uses the last project', async () => {
    const stub = stubApi(undefined, state(1, { running: null }));
    render(Tile, { props: tileProps({ api: stub.api, data: snap(1, false) }) });
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Start Alpha' })).toBeTruthy());
    await fireEvent.click(screen.getByRole('button', { name: 'Start Alpha' }));
    expect(stub.post).toHaveBeenCalledWith('/timer/start', { projectId: 'p1' });
  });
  it('no edit controls at view level', async () => {
    const stub = stubApi();
    render(Tile, { props: tileProps({ level: 'view', api: stub.api }) });
    await vi.waitFor(() => expect(stub.get).toHaveBeenCalled());
    expect(document.querySelector('[data-edit]')).toBeNull();
  });
  it('a shared page shows a neutral state: no private call, no names', async () => {
    const stub = stubApi();
    render(Tile, { props: tileProps({ isOwner: false, api: stub.api }) });
    await tick();
    expect(stub.get).not.toHaveBeenCalled();
    expect(document.querySelector('[data-edit]')).toBeNull();
    expect(document.body.textContent).toContain('A timer is running');
    expect(document.body.textContent).not.toContain('Alpha');
  });
  it('hints at a timer running over 24 hours', async () => {
    const stub = stubApi(undefined, state(1, { running: { entryId: 'e', projectId: 'p1', startedAt: '2025-12-30T10:00:00.000Z' } }));
    render(Tile, { props: tileProps({ api: stub.api }) });
    await vi.waitFor(() => expect(document.body.textContent).toContain('cut at 24 hours'));
  });
});

describe('Detail', () => {
  it('loads the overview, and stop posts', async () => {
    const stub = stubApi();
    render(Detail, { props: detailProps({ api: stub.api }) });
    await vi.waitFor(() => expect(stub.get).toHaveBeenCalledWith('/overview'));
    await vi.waitFor(() => expect(screen.getAllByRole('button', { name: 'Stop' }).length).toBeGreaterThan(0));
    await fireEvent.click(screen.getAllByRole('button', { name: 'Stop' })[0] as HTMLElement);
    expect(stub.post).toHaveBeenCalledWith('/timer/stop');
  });
  it('lists per-project totals for the 14 days', async () => {
    render(Detail, { props: detailProps() });
    await vi.waitFor(() => expect(document.querySelector('.per-project li')).toBeTruthy());
    expect(document.querySelector('.per-project')?.textContent).toContain('2:00');
    expect(document.querySelector('.per-project [data-user]')?.textContent).toBe('Alpha');
  });
  it('deleting an entry needs the confirm step', async () => {
    const stub = stubApi();
    render(Detail, { props: detailProps({ api: stub.api }) });
    await vi.waitFor(() => expect(document.querySelector('.entries li')).toBeTruthy());
    const del = screen.getAllByRole('button', { name: 'Delete' });
    await fireEvent.click(del[del.length - 1] as HTMLElement);
    await fireEvent.click(screen.getByRole('button', { name: 'Delete entry?' }));
    expect(stub.del).toHaveBeenCalledWith('/entries/e1');
  });
  it('view level shows no edit controls and no overview call on a shared page', async () => {
    const stub = stubApi();
    render(Detail, { props: detailProps({ api: stub.api, level: 'view' }) });
    await vi.waitFor(() => expect(stub.get).toHaveBeenCalled());
    expect(document.querySelector('[data-edit]')).toBeNull();
    cleanup();
    const shared = stubApi();
    render(Detail, { props: detailProps({ api: shared.api, isOwner: false }) });
    expect(shared.get).not.toHaveBeenCalled();
  });
  it('a running entry has no end input and only changed fields are sent', async () => {
    const stub = stubApi();
    render(Detail, { props: detailProps({ api: stub.api }) });
    await vi.waitFor(() => expect(document.querySelector('.entries li')).toBeTruthy());
    await fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryByText('To')).toBeNull();
    const note = screen.getByLabelText('Note');
    await fireEvent.input(note, { target: { value: 'hello' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(stub.patch).toHaveBeenCalledWith('/entries/e1', { note: 'hello' }));
  });
  it('shows an error when saving fails', async () => {
    const stub = stubApi(() => Promise.reject(new Error('down')));
    render(Detail, { props: detailProps({ api: stub.api }) });
    await vi.waitFor(() => expect(screen.getAllByRole('button', { name: 'Stop' }).length).toBeGreaterThan(0));
    await fireEvent.click(screen.getAllByRole('button', { name: 'Stop' })[0] as HTMLElement);
    await vi.waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not save.'));
  });
});
