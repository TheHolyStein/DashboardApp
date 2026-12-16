import { runClientContractSuite } from '@dash/module-kit/client';
import client from '../client/index.js';

runClientContractSuite(client, {
  moduleDir: import.meta.dirname + '/..',
  tileFixture: 'tile',
  // detailFixture: 'detail',   // fixtures/detail.json when the detail view needs different data than the tile
  // tileOnly: true,            // module without a Detail view
});

import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { DetailProps, ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import Detail from '../client/Detail.svelte';
import { conflicts, mmss, move, place, toggleNote } from '../client/model.js';
import type { Game, Snapshot } from '../manifest.js';
import { loadFixture } from '@dash/module-kit/testing';

describe('model', () => {
  it('finds clashes in rows, columns and boxes', () => {
    const v = new Array<number>(81).fill(0);
    v[0] = 5;
    v[8] = 5; // same row
    v[40] = 7;
    v[76] = 7; // same column (4)
    v[10] = 3;
    v[20] = 3; // same box
    expect([...conflicts(v)].sort((a, b) => a - b)).toEqual([0, 8, 10, 20, 40, 76]);
    expect(conflicts(new Array<number>(81).fill(0)).size).toBe(0);
  });
  it('moves within the grid, notes toggle, placing clears peer notes, mmss formats', () => {
    expect(move(0, -1, -1)).toBe(0);
    expect(move(80, 1, 1)).toBe(80);
    expect(move(10, 1, 0)).toBe(19);
    expect(toggleNote(toggleNote(0, 3), 3)).toBe(0);
    const v = new Array<number>(81).fill(0);
    const p = new Array<number>(81).fill(0b100);
    place(v, p, 0, 3);
    expect(v[0]).toBe(3);
    expect(p[0]).toBe(0);
    expect(p[1]).toBe(0);
    expect(p[30]).toBe(0b100);
    expect(mmss(75)).toBe('1:15');
    expect(mmss(3725)).toBe('1:02:05');
  });
});

const game = (over: Partial<Game> = {}): Game => ({
  date: '2026-12-12',
  difficulty: 'easy',
  givens: '5' + '0'.repeat(80),
  values: '5' + '0'.repeat(80),
  pencil: new Array<number>(81).fill(0),
  elapsedSec: 0,
  solved: false,
  solvedSec: null,
  ...over,
});

function detailProps(api: ModuleApi, over: Partial<DetailProps<Snapshot>> = {}): DetailProps<Snapshot> {
  return {
    data: loadFixture<Snapshot>(import.meta.dirname + '/..', 'tile'),
    updatedAt: '2026-12-12T10:00:00Z',
    stale: false,
    settings: {},
    level: 'edit',
    mode: 'day',
    api,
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
const stub = () => {
  const get = vi.fn(() => Promise.resolve(game()));
  const put = vi.fn((_p: string, body: unknown) => Promise.resolve(game({ values: (body as { values: string }).values })));
  const post = vi.fn(() => Promise.resolve({ wrong: [1] }));
  return { get, put, post, api: { get, put, post, patch: vi.fn(), delete: vi.fn() } as unknown as ModuleApi };
};

describe('Detail', () => {
  it('keyboard: digits fill a cell, givens stay, P toggles pencil, Backspace clears, a clash is marked', async () => {
    cleanup();
    const s = stub();
    render(Detail, detailProps(s.api));
    const cell = (r: number, c: number) => screen.getByLabelText(new RegExp(`^Row ${r}, column ${c},`));
    await waitFor(() => expect(cell(1, 2)).toBeTruthy());
    expect(s.get).toHaveBeenCalledWith('/game', { difficulty: 'easy' });
    expect(cell(1, 1).getAttribute('aria-label')).toContain('given 5');
    const second = cell(1, 2);
    await fireEvent.focus(second);
    await fireEvent.keyDown(second, { key: '5' }); // same row as the given 5
    expect(cell(1, 2).getAttribute('aria-label')).toContain('value 5');
    expect(cell(1, 2).className).toContain('clash');
    await fireEvent.keyDown(cell(1, 2), { key: 'Backspace' });
    expect(cell(1, 2).getAttribute('aria-label')).toContain('empty');
    await fireEvent.keyDown(cell(1, 2), { key: 'p' });
    await fireEvent.keyDown(cell(1, 2), { key: '3' });
    expect(cell(1, 2).getAttribute('aria-label')).toContain('notes 3');
    await fireEvent.keyDown(cell(1, 2), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cell(1, 3));
    await fireEvent.focus(cell(1, 1));
    await fireEvent.keyDown(cell(1, 1), { key: '7' });
    expect(cell(1, 1).getAttribute('aria-label')).toContain('given 5');
    await waitFor(() => expect(s.put).toHaveBeenCalled(), { timeout: 2000 });
  });

  it('viewers get a read-only grid without the number pad', async () => {
    cleanup();
    const s = stub();
    const { container } = render(Detail, detailProps(s.api, { level: 'view' }));
    await waitFor(() => expect(container.querySelector('.grid')).toBeTruthy());
    expect(container.querySelector('[data-edit]')).toBeNull();
  });

  it('check shows the wrong cells marked', async () => {
    cleanup();
    const s = stub();
    const { container } = render(Detail, detailProps(s.api));
    await waitFor(() => expect(container.querySelector('.grid')).toBeTruthy());
    await fireEvent.click(screen.getByText('Check'));
    await waitFor(() => expect(container.querySelectorAll('.cell.wrong')).toHaveLength(1));
  });
});
