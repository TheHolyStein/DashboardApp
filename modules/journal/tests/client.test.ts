import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import client from '../client/index.js';
import Detail from '../client/Detail.svelte';
import Tile from '../client/Tile.svelte';
import { dayPoint, parseRating, ratingPoints } from '../client/model.js';
import { prompts } from '../client/prompts.js';
import { PROMPT_COUNT, type EntryAnswer, type Overview, type Snapshot } from '../manifest.js';

runClientContractSuite(client, {
  moduleDir: import.meta.dirname + '/..',
  tileFixture: 'tile',
});

afterEach(cleanup);

const t = (_k: string, fb: string, vars?: Record<string, string | number>): string =>
  fb.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k] ?? ''));

const overview: Overview = {
  date: '2026-12-12',
  promptIndex: 3,
  today: null,
  streak: 4,
  best: 9,
  week: ['06', '07', '08', '09', '10', '11', '12'].map((d, i) => ({ date: `2026-12-${d}`, mood: i === 2 ? null : 3 })),
  chart: [{ date: '2026-12-12', mood: 4, energy: 2 }],
};

function fakeApi(handlers: Record<string, (body?: unknown) => unknown>): { api: ModuleApi; calls: string[] } {
  const calls: string[] = [];
  const run = (verb: string) => (path: string, body?: unknown): Promise<unknown> => {
    calls.push(`${verb} ${path}`);
    const h = handlers[`${verb} ${path}`];
    if (!h) return Promise.reject(new Error('no handler'));
    return Promise.resolve(h(body));
  };
  return {
    calls,
    api: { get: run('GET'), post: run('POST'), put: run('PUT'), patch: run('PATCH'), delete: run('DELETE') } as unknown as ModuleApi,
  };
}

const base = { settings: {}, instanceId: 'i1', mode: 'day', t, locale: 'en-US', timeZone: 'UTC', updatedAt: null, stale: false } as const;

describe('model', () => {
  it('has one prompt per index', () => {
    expect(prompts(t)).toHaveLength(PROMPT_COUNT);
    expect(new Set(prompts(t)).size).toBe(PROMPT_COUNT);
  });
  it('builds rating points with gaps and validates ratings', () => {
    expect(ratingPoints([{ date: '2026-12-12', mood: null, energy: 2 }], 'mood')).toEqual([[dayPoint('2026-12-12'), null]]);
    expect([parseRating(0), parseRating(3), parseRating(6), parseRating(null)]).toEqual([null, 3, null, null]);
  });
});

describe('Tile', () => {
  const data: Snapshot = { date: '2026-12-12', promptIndex: 3 };
  const props = (over: Partial<TileProps<Snapshot>>, api: ModuleApi): TileProps<Snapshot> =>
    ({ ...base, data, level: 'edit', isOwner: true, size: { w: 3, h: 2 }, api, openDetail: () => {}, ...over });

  it('owner sees streak and seven dots', async () => {
    const { api } = fakeApi({ 'GET /overview': () => overview });
    const { container } = render(Tile, props({}, api));
    await waitFor(() => expect(screen.getByText('Not written yet')).toBeTruthy());
    expect(container.querySelectorAll('.dot')).toHaveLength(7);
    expect(container.querySelector('.streak [data-value]')?.textContent).toBe('4');
  });

  it('a non-owner never calls the API and sees no private data', () => {
    const { api, calls } = fakeApi({});
    const { container } = render(Tile, props({ isOwner: false }, api));
    expect(calls).toEqual([]);
    expect(screen.getByText('This journal is private.')).toBeTruthy();
    expect(container.querySelector('.dot')).toBeNull();
  });
});

describe('Detail', () => {
  const dprops = (over: Partial<DetailProps<Snapshot>>, api: ModuleApi): DetailProps<Snapshot> =>
    ({ ...base, data: { date: '2026-12-12', promptIndex: 3 }, level: 'edit', isOwner: true, api, params: {}, close: () => {}, ...over });

  it('saves the entry with the chosen mood', async () => {
    const answer: EntryAnswer = { date: '2026-12-12', promptIndex: 3, entry: { date: '2026-12-12', mood: 4, energy: null, gratitude: [], text: 'Hi', updatedAt: 'x' } };
    let sent: unknown;
    const { api } = fakeApi({
      'GET /overview': () => overview,
      'GET /entries': () => ({ items: [], next: null }),
      'PUT /entries/2026-12-12': (b) => {
        sent = b;
        return answer;
      },
    });
    render(Detail, dprops({}, api));
    await waitFor(() => expect((screen.getByLabelText<HTMLInputElement>('Day')).value).toBe('2026-12-12'));
    await fireEvent.click(screen.getAllByRole('button', { name: '4' })[0]!);
    await fireEvent.input(screen.getByLabelText('Your entry'), { target: { value: 'Hi' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual({ mood: 4, energy: null, gratitude: ['', '', ''], text: 'Hi' }));
  });

  it('a non-owner shows the prompt only and makes no request', () => {
    const { api, calls } = fakeApi({});
    render(Detail, dprops({ isOwner: false }, api));
    expect(calls).toEqual([]);
    expect(screen.getByText('This journal is private.')).toBeTruthy();
  });
});
