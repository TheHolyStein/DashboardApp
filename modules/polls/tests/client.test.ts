import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { PollList, Snapshot, WirePoll } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');
afterEach(() => cleanup());
const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

const poll = (over: Partial<WirePoll> = {}): WirePoll => ({
  id: 'p1',
  question: 'Pizza or pasta?',
  multiple: false,
  anonymous: false,
  allowAdd: false,
  createdBy: { id: 'u1', name: 'Dana' },
  createdAt: '2026-12-12T10:00:00.000Z',
  closesAt: null,
  closedAt: null,
  open: true,
  totalVoters: 1,
  options: [
    { id: 'o1', label: 'Pizza', count: 1, pct: 100, voters: ['Eli'] },
    { id: 'o2', label: 'Pasta', count: 0, pct: 0, voters: [] },
  ],
  mine: [],
  canManage: true,
  ...over,
});
const api = (get: unknown, post: unknown = vi.fn()): ModuleApi =>
  ({ get, post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() }) as unknown as ModuleApi;

const tileProps = (a: ModuleApi): TileProps<Snapshot> =>
  ({ data: snapshot, updatedAt: null, stale: false, settings: {}, instanceId: 'i', level: 'view', size: { w: 3, h: 3 }, mode: 'day', api: a, t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, openDetail: () => undefined }) as unknown as TileProps<Snapshot>;
const detailProps = (a: ModuleApi, level: 'view' | 'edit'): DetailProps<Snapshot> =>
  ({ data: snapshot, updatedAt: null, stale: false, settings: {}, instanceId: 'i', level, mode: 'day', api: a, t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, params: {}, close: () => undefined }) as unknown as DetailProps<Snapshot>;

describe('Tile', () => {
  it('hides polls already voted in and votes with one tap at view level', async () => {
    const post = vi.fn(() => Promise.resolve({}));
    const get = vi.fn(() => Promise.resolve({ rev: 1, mine: { p2: ['o4'] } }));
    const { container, getByText } = render(client.Tile, { props: tileProps(api(get, post)) });
    await settle();
    expect(container.textContent).toContain('Pizza or pasta tonight?');
    expect(container.textContent).not.toContain('Which weekend');
    expect(container.querySelector('[data-edit]')).toBeNull();
    await fireEvent.click(getByText('Pasta'));
    await settle();
    expect(post).toHaveBeenCalledWith('/polls/p1/vote', { optionIds: ['o2'] });
    expect(container.textContent).toContain('You voted in every open poll.');
  });
});

describe('Detail', () => {
  it('shows voter names on named polls, marks the choice and changes a vote', async () => {
    const list: PollList = { rev: 1, polls: [poll({ mine: ['o1'] })] };
    const post = vi.fn(() => Promise.resolve(list));
    const { container, getByText } = render(client.Detail, { props: detailProps(api(() => Promise.resolve(list), post), 'view') });
    await settle();
    expect(container.textContent).toContain('Eli');
    expect(container.querySelector('[data-edit]')).toBeNull();
    await fireEvent.click(getByText('Pasta'));
    expect(post).toHaveBeenCalledWith('/polls/p1/vote', { optionIds: ['o2'] });
  });

  it('shows no voter names on an anonymous poll', async () => {
    const list: PollList = {
      rev: 1,
      polls: [poll({ anonymous: true, options: [{ id: 'o1', label: 'Pizza' }] })],
    };
    const { container } = render(client.Detail, { props: detailProps(api(() => Promise.resolve(list)), 'view') });
    await settle();
    expect(container.querySelector('.who')).toBeNull();
    expect(container.textContent).toContain('Anonymous');
    expect(container.textContent).toContain('Results appear when the poll closes.');
    expect(container.querySelector('.num')).toBeNull();
  });

  it('offers create, close and delete only at edit level', async () => {
    const list: PollList = { rev: 1, polls: [poll()] };
    const { container } = render(client.Detail, { props: detailProps(api(() => Promise.resolve(list)), 'edit') });
    await settle();
    expect(container.querySelectorAll('[data-edit]').length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).toContain('Close poll');
  });
});
