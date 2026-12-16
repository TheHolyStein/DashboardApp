import { runClientContractSuite } from '@dash/module-kit/client';
import client from '../client/index.js';

runClientContractSuite(client, {
  moduleDir: import.meta.dirname + '/..',
  tileFixture: 'tile',
  // detailFixture: 'detail',   // fixtures/detail.json when the detail view needs different data than the tile
  // tileOnly: true,            // module without a Detail view
});

import { afterEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, unmount, tick, type Component } from 'svelte';
import { identityT } from '@dash/ui';
import { loadFixture } from '@dash/module-kit/testing';
import type { Snapshot, State } from '../manifest.js';
import { parseScore } from '../client/model.js';

const snap = loadFixture<Snapshot>(import.meta.dirname + '/..', 'tile');
const handles: Array<() => void> = [];
afterEach(() => {
  while (handles.length) handles.pop()?.();
  document.body.innerHTML = '';
});
function show(component: unknown, props: object): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'));
  const inst = mount(component as Component<Record<string, unknown>>, { target, props: props as Record<string, unknown> });
  handles.push(() => void unmount(inst));
  flushSync();
  return target;
}
const common = { updatedAt: null, stale: false, settings: {}, instanceId: 'i1', size: { w: 3, h: 3 }, mode: 'day', t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, openDetail: () => undefined, params: {}, close: () => undefined };

const game: State['active'] = {
  id: 'g1', name: 'Uno', rule: 'high', status: 'active', createdAt: 'x', finishedAt: null, winners: [],
  players: [{ key: 'u:u1', name: 'Dana', userId: 'u1' }, { key: 'g:oma', name: 'Oma', userId: null }],
  rounds: [{ id: 'r1', n: 1, scores: { 'u:u1': 4, 'g:oma': 7 } }],
  totals: { 'u:u1': 4, 'g:oma': 7 }, leaders: ['g:oma'],
};
const full: State = {
  active: game, history: [], stats: { overall: [], perGame: [] }, tallies: [{ id: 't1', name: 'Sixes', count: 3 }], recentNames: ['Uno'],
  users: [{ id: 'u1', name: 'Dana' }, { id: 'u2', name: 'Eli' }],
};
const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await tick();
  }
};

describe('scoreboard client', () => {
  test('parseScore', () => {
    expect([parseScore(''), parseScore(' -4 '), parseScore('1.5'), parseScore('abc'), parseScore('2000000')]).toEqual([0, -4, null, null, null]);
  });

  test('tile shows the leader of the running game', () => {
    const root = show(client.Tile, { ...common, data: snap, level: 'view', api: {} });
    expect(root.querySelectorAll('li')).toHaveLength(3);
    expect(root.querySelector('li[data-leader="true"]')?.textContent).toContain('Dana');
  });

  test('tile shows the last winner without an active game', () => {
    const root = show(client.Tile, { ...common, data: { ...snap, active: null }, level: 'view', api: {} });
    expect(root.textContent).toContain('Eli');
  });

  test('detail submits a round with an input per player', async () => {
    const post = vi.fn(() => Promise.resolve({ ...full }));
    const api = { get: vi.fn(() => Promise.resolve(full)), post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() };
    const root = show(client.Detail, { ...common, data: snap, level: 'edit', api });
    await settle();
    const inputs = root.querySelectorAll<HTMLInputElement>('input[data-score]');
    expect(inputs).toHaveLength(2);
    inputs[0]!.value = '5';
    inputs[0]!.dispatchEvent(new Event('input', { bubbles: true }));
    inputs[1]!.value = '-2';
    inputs[1]!.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector('form[data-edit]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(post).toHaveBeenCalledWith('/games/g1/rounds', { scores: { 'u:u1': 5, 'g:oma': -2 } });
  });

  test('a viewer gets no edit controls', async () => {
    const api = { get: vi.fn(() => Promise.resolve(full)), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() };
    const root = show(client.Detail, { ...common, data: snap, level: 'view', api });
    await settle();
    expect(root.querySelector('[data-edit]')).toBeNull();
    expect(root.textContent).toContain('Sixes');
  });

  test('deleting a counter (204, no body) reloads instead of blanking the detail', async () => {
    const before: State = { ...full, active: null };
    const after: State = { ...before, tallies: [] };
    const get = vi.fn().mockResolvedValueOnce(before).mockResolvedValue(after);
    const del = vi.fn<(path: string) => Promise<undefined>>(() => Promise.resolve(undefined));
    const root = show(client.Detail, { ...common, data: snap, level: 'edit', api: { get, post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: del } });
    await settle();
    const click = async (text: string): Promise<void> => {
      [...root.querySelectorAll<HTMLButtonElement>('.actions button')].find((x) => x.textContent?.trim() === text)?.click();
      await settle();
    };
    await click('Delete');
    await click('Delete?');
    expect(del.mock.calls[0]?.[0]).toBe('/tallies/t1');
    expect(root.textContent).not.toContain('Loading');
    expect(root.textContent).toContain('No counters yet');
  });
});
