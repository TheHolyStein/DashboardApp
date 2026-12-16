import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import Tile from '../client/Tile.svelte';
import Detail from '../client/Detail.svelte';
import type { HistoryItem, Mine, Snapshot } from '../manifest.js';

const dir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir: dir, tileFixture: 'tile' });

const snap = loadFixture<Snapshot>(dir, 'tile');
const open: Mine = { date: snap.date, qid: snap.qid, answered: false, choice: null, correct: null, correctAnswer: null, streak: 0 };
const done: Mine = { date: snap.date, qid: snap.qid, answered: true, choice: 1, correct: true, correctAnswer: 'Canberra', streak: 3 };
const past: HistoryItem[] = [{ date: '2026-12-11', question: 'Old?', category: 'x', difficulty: 'easy', source: 'bundled', choices: ['a', 'b', 'c', 'd'], correctAnswer: 'b', myChoice: 0 }];

function api(mine: Mine) {
  const get = vi.fn((path: string) => Promise.resolve(path === '/history' ? past : mine));
  const post = vi.fn(() => Promise.resolve(done));
  return { get, post, api: { get, post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() } as unknown as ModuleApi };
}
const tile = (a: ModuleApi, over: Partial<TileProps<Snapshot>> = {}): TileProps<Snapshot> => ({
  data: snap, updatedAt: null, stale: false, settings: {}, level: 'view', size: { w: 4, h: 3 }, mode: 'day', api: a,
  t: identityT, locale: 'en', timeZone: 'UTC', isOwner: false, instanceId: 'i1', openDetail: () => undefined, ...over,
});
afterEach(cleanup);

describe('Tile', () => {
  it('answers with a button at view level and then shows the result', async () => {
    const s = api(open);
    render(Tile, { props: tile(s.api) });
    await fireEvent.click(screen.getByText('Canberra'));
    expect(s.post).toHaveBeenCalledWith('/answer', { qid: snap.qid, choice: 1 });
    await waitFor(() => expect(screen.getByText(/Correct!/)).toBeTruthy());
    expect(screen.getAllByRole('button').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });

  it('shows the stored result when already answered', async () => {
    render(Tile, { props: tile(api(done).api) });
    await waitFor(() => expect(screen.getByText('(correct)')).toBeTruthy());
  });

  it('a one-row tile shows the question and an Answer button that opens the detail', async () => {
    const openDetail = vi.fn();
    render(Tile, { props: tile(api(open).api, { size: { w: 2, h: 1 }, openDetail }) });
    expect(screen.queryByText('Canberra')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(openDetail).toHaveBeenCalled();
  });
});

describe('Detail', () => {
  it('lists scoreboard and past answers', async () => {
    const d: DetailProps<Snapshot> = {
      data: snap, updatedAt: null, stale: false, settings: {}, level: 'view', mode: 'day', api: api(open).api, t: identityT,
      locale: 'en', timeZone: 'UTC', isOwner: false, instanceId: 'i1', params: {}, close: () => undefined,
    };
    render(Detail, { props: d });
    expect(screen.getByText('Alex')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Old?')).toBeTruthy());
    expect(screen.getByText('you missed it', { exact: false })).toBeTruthy();
  });
});
