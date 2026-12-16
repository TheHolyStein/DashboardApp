import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import client from '../client/index.js';
import Detail from '../client/Detail.svelte';
import Tile from '../client/Tile.svelte';
import type { Overview, Snapshot } from '../manifest.js';
import { formatMl, fraction, isCurrent, newer, parseSizes, weekdayLabel } from '../client/model.js';

runClientContractSuite(client, { moduleDir: import.meta.dirname + '/..', tileFixture: 'tile' });

afterEach(cleanup);

const snap = (rev: number, epoch = 'e1', date = '2026-12-12'): Snapshot => ({ epoch, rev, date });
const t = (_k: string, fb: string, vars?: Record<string, string | number>): string =>
  fb.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k] ?? ''));

const overviewOf = (rev: number, totalMl: number, date = '2026-12-12'): Overview => ({
  ...snap(rev, 'e1', date),
  goalMl: 2000,
  totalMl,
  sizes: [250],
  streak: 0,
  canUndo: false,
  days: [{ date, ml: totalMl }],
  prefs: { goalMl: 2000, sizes: [250], reminders: { enabled: false, wakeHour: 8, sleepHour: 22, everyMin: 90 } },
  history: [{ date, ml: totalMl }],
  entries: [],
});

function fakeApi(get: () => unknown): { api: ModuleApi; calls: string[] } {
  const calls: string[] = [];
  const api = {
    get: (path: string) => {
      calls.push(`GET ${path}`);
      return Promise.resolve(get());
    },
  } as unknown as ModuleApi;
  return { api, calls };
}

const base = { settings: {}, instanceId: 'i1', mode: 'day', t, locale: 'en-US', timeZone: 'UTC', updatedAt: null, stale: false } as const;
const tileProps = (data: Snapshot, api: ModuleApi, over: Partial<TileProps<Snapshot>> = {}): TileProps<Snapshot> =>
  ({ ...base, data, level: 'edit', isOwner: true, size: { w: 3, h: 3 }, api, openDetail: () => {}, ...over });
const detailProps = (data: Snapshot, api: ModuleApi, over: Partial<DetailProps<Snapshot>> = {}): DetailProps<Snapshot> =>
  ({ ...base, data, level: 'edit', isOwner: true, api, params: {}, close: () => {}, ...over });

describe('client model', () => {
  it('keeps the newer value', () => {
    expect(newer(snap(5), snap(4)).rev).toBe(5);
    expect(newer(snap(5), snap(6)).rev).toBe(6);
    expect(newer(snap(5), snap(1, 'e2')).epoch).toBe('e2');
    expect(newer(undefined, snap(1)).rev).toBe(1);
  });
  it('isCurrent compares epoch, rev and date', () => {
    expect(isCurrent(snap(5), snap(5))).toBe(true);
    expect(isCurrent(snap(5), snap(4))).toBe(true);
    expect(isCurrent(snap(5), snap(6))).toBe(false);
    expect(isCurrent(snap(5), snap(5, 'e1', '2026-12-13'))).toBe(false);
    expect(isCurrent(snap(5), snap(5, 'e2'))).toBe(false);
    expect(isCurrent(undefined, snap(1))).toBe(false);
  });
  it('fraction clamps; parseSizes validates; formats', () => {
    expect(fraction(3000, 2000)).toBe(1);
    expect(fraction(500, 2000)).toBe(0.25);
    expect(fraction(1, 0)).toBe(0);
    expect(parseSizes('150, 250 500')).toEqual([150, 250, 500]);
    expect(parseSizes('')).toBeNull();
    expect(parseSizes('1,2,3,4,5,6')).toBeNull();
    expect(parseSizes('5')).toBeNull();
    expect(parseSizes('abc')).toBeNull();
    expect(formatMl(1250, 'en-US')).toBe('1,250 ml');
    expect(weekdayLabel('2026-01-05', 'en-US')).toBe('Mon');
  });
});

describe('Tile', () => {
  it('refetches when the pushed stamp is newer (another device, midnight)', async () => {
    let current = overviewOf(1, 250);
    const { api, calls } = fakeApi(() => current);
    const { rerender } = render(Tile, tileProps(snap(1), api));
    await waitFor(() => expect(screen.getAllByText('250 ml').length).toBeGreaterThan(0));
    expect(calls).toHaveLength(1);
    current = overviewOf(2, 750);
    await rerender(tileProps(snap(2), api));
    await waitFor(() => expect(screen.getAllByText('750 ml').length).toBeGreaterThan(0));
    current = overviewOf(2, 0, '2026-12-13');
    await rerender(tileProps(snap(2, 'e1', '2026-12-13'), api));
    await waitFor(() => expect(screen.getAllByText('0 ml').length).toBeGreaterThan(0));
    expect(calls).toHaveLength(3);
  });

  it('a non-owner makes no request and sees no amounts', () => {
    const { api, calls } = fakeApi(() => overviewOf(1, 999));
    const { container } = render(Tile, tileProps(snap(1), api, { isOwner: false }));
    expect(calls).toEqual([]);
    expect(screen.getByText('Hydration is private to its owner.')).toBeTruthy();
    expect(container.textContent).not.toMatch(/ml/);
  });
});

describe('Detail', () => {
  it('refetches on a newer pushed stamp instead of staying on the first fetch', async () => {
    let current = overviewOf(1, 250);
    const { api, calls } = fakeApi(() => current);
    const { rerender } = render(Detail, detailProps(snap(1), api));
    await waitFor(() => expect(screen.getAllByText('250 ml').length).toBeGreaterThan(0));
    current = overviewOf(2, 1000);
    await rerender(detailProps(snap(2), api));
    await waitFor(() => expect(screen.getAllByText('1,000 ml').length).toBeGreaterThan(0));
    expect(calls).toHaveLength(2);
  });

  it('a non-owner makes no request', () => {
    const { api, calls } = fakeApi(() => overviewOf(1, 5));
    render(Detail, detailProps(snap(1), api, { isOwner: false }));
    expect(calls).toEqual([]);
    expect(screen.getByText('Hydration is private to its owner.')).toBeTruthy();
  });
});
