import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost, type MockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { dailyPuzzle, toText } from '../server/generator.js';
import type { Game, Snapshot } from '../manifest.js';

const DAY = '2026-12-12';
const NOW = `${DAY}T10:00:00Z`;

async function setup(now = NOW): Promise<{ host: MockHost; router: MockRouter }> {
  const host = await createMockHostWithSetup(server, {
    now: new Date(now),
    prepare: (h) => {
      h.setUsers([
        { id: 'u1', name: 'Dana', handle: 'dana', timeZone: 'Pacific/Auckland' },
        { id: 'u2', name: 'Eli', handle: 'eli', timeZone: 'UTC' },
      ]);
      h.setInstances([
        { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} },
        { id: 'i2', ownerId: 'u2', pageId: 'p2', settings: {} },
      ]);
    },
  });
  return { host, router: createMockRouter(server, host) };
}

const save = (router: MockRouter, body: Record<string, unknown>, user = 'u1', level: 'edit' | 'view' = 'edit') =>
  router.call('PUT', '/game', { level, user: { id: user }, body });
const zeros = new Array<number>(81).fill(0);
const snapFor = (host: MockHost, id: string): Snapshot => host.pushed.filter((p) => p.instanceId === id).at(-1)?.data as Snapshot;

describe('sudoku routes', () => {
  it('GET /game gives givens and values, never the solution, and is the same puzzle for everyone', async () => {
    const { router } = await setup();
    const a = (await router.call('GET', '/game', { level: 'view', user: { id: 'u1' }, query: { difficulty: 'easy' } })).body as Game;
    const b = (await router.call('GET', '/game', { level: 'view', user: { id: 'u2' }, query: { difficulty: 'easy' } })).body as Game;
    const { puzzle, solution } = dailyPuzzle(DAY, 'easy');
    expect(a.givens).toBe(toText(puzzle));
    expect(b.givens).toBe(a.givens);
    expect(a.values).toBe(a.givens);
    expect(JSON.stringify(a)).not.toContain(toText(solution));
    expect(a).toMatchObject({ date: DAY, solved: false, elapsedSec: 0 });
  });

  it('puzzle day is the UTC date, whatever the user zone', async () => {
    const { router } = await setup('2026-12-12T23:30:00Z'); // already 13 Dec in Auckland
    const g = (await router.call('GET', '/game', { level: 'view', user: { id: 'u1' } })).body as Game;
    expect(g.date).toBe('2026-12-12');
  });

  it('saves values and notes per user, clamps elapsed, and keeps users apart', async () => {
    const { host, router } = await setup();
    const { puzzle } = dailyPuzzle(DAY, 'easy');
    const values = puzzle.slice();
    const free = puzzle.findIndex((v) => v === 0);
    values[free] = 9;
    const pencil = zeros.slice();
    pencil[free + 1] = 5;
    const res = await save(router, { difficulty: 'easy', values: toText(values), pencil, elapsedSec: 5000 });
    expect(res.status).toBe(200);
    const g = res.body as Game;
    expect(g.values).toBe(toText(values));
    expect(g.elapsedSec).toBe(30); // first save may claim at most 30 s
    host.advance(60_000);
    const g2 = (await save(router, { difficulty: 'easy', values: toText(values), pencil, elapsedSec: 10 })).body as Game;
    expect(g2.elapsedSec).toBe(30); // never goes down
    const g3 = (await save(router, { difficulty: 'easy', values: toText(values), pencil, elapsedSec: 400 })).body as Game;
    expect(g3.elapsedSec).toBe(33);
    const other = (await router.call('GET', '/game', { level: 'view', user: { id: 'u2' } })).body as Game;
    expect(other.values).toBe(other.givens);
    expect(snapFor(host, 'i1').mine.easy).toMatchObject({ state: 'started', filled: 1 });
    expect(snapFor(host, 'i2')?.mine.easy ?? { state: 'new' }).toMatchObject({ state: 'new' });
  });

  it('rejects bad bodies (422), changed givens (422) and viewers (403)', async () => {
    const { router } = await setup();
    const { puzzle } = dailyPuzzle(DAY, 'easy');
    const base = { difficulty: 'easy', values: toText(puzzle), pencil: zeros, elapsedSec: 0 };
    expect((await save(router, { ...base, values: '123' })).status).toBe(422);
    expect((await save(router, { ...base, difficulty: 'insane' })).status).toBe(422);
    expect((await save(router, { ...base, pencil: [1] })).status).toBe(422);
    expect((await save(router, { ...base, elapsedSec: -1 })).status).toBe(422);
    const given = puzzle.findIndex((v) => v !== 0);
    const changed = puzzle.slice();
    changed[given] = (puzzle[given]! % 9) + 1;
    expect((await save(router, { ...base, values: toText(changed) })).status).toBe(422);
    expect((await save(router, base, 'u1', 'view')).status).toBe(403);
    expect((await router.call('POST', '/check', { level: 'view', body: { difficulty: 'easy' } })).status).toBe(403);
  });

  it('check lists only wrong filled cells', async () => {
    const { router } = await setup();
    const { puzzle, solution } = dailyPuzzle(DAY, 'easy');
    const blanks = puzzle.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
    const values = puzzle.slice();
    values[blanks[0]!] = solution[blanks[0]!]!;
    values[blanks[1]!] = (solution[blanks[1]!]! % 9) + 1;
    await save(router, { difficulty: 'easy', values: toText(values), pencil: zeros, elapsedSec: 3 });
    const res = await router.call('POST', '/check', { level: 'edit', user: { id: 'u1' }, body: { difficulty: 'easy' } });
    expect(res.body).toEqual({ wrong: [blanks[1]] });
    expect((await router.call('POST', '/check', { level: 'edit', user: { id: 'u2' }, body: { difficulty: 'easy' } })).body).toEqual({ wrong: [] });
  });

  it('a correct final grid is validated server side, lands on the leaderboard, and then is final', async () => {
    const { host, router } = await setup();
    const { solution } = dailyPuzzle(DAY, 'easy');
    const wrongFull = solution.slice();
    const p = dailyPuzzle(DAY, 'easy').puzzle;
    const [a, b] = p.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
    [wrongFull[a!], wrongFull[b!]] = [wrongFull[b!]!, wrongFull[a!]!]; // swapped cells: full but wrong (usually)
    if (wrongFull[a!] !== solution[a!]) {
      const bad = (await save(router, { difficulty: 'easy', values: toText(wrongFull), pencil: zeros, elapsedSec: 20 })).body as Game;
      expect(bad.solved).toBe(false);
    }
    host.advance(30_000);
    const ok = (await save(router, { difficulty: 'easy', values: toText(solution), pencil: zeros, elapsedSec: 45 })).body as Game;
    expect(ok).toMatchObject({ solved: true, solvedSec: 45 });
    expect(snapFor(host, 'i1').board.easy).toEqual([{ name: 'Dana', seconds: 45, mine: true }]);
    expect(snapFor(host, 'i2').board.easy).toEqual([{ name: 'Dana', seconds: 45, mine: false }]);
    expect(JSON.stringify(snapFor(host, 'i2'))).not.toContain(toText(solution));
    expect((await save(router, { difficulty: 'easy', values: toText(solution), pencil: zeros, elapsedSec: 10 })).status).toBe(409);
    const board = (await router.call('GET', '/board', { level: 'view', user: { id: 'u2' } })).body as { board: Snapshot['board'] };
    expect(board.board.easy[0]).toEqual({ name: 'Dana', seconds: 45, mine: false });
  });

  it('rollover job moves the snapshot to the next UTC day', async () => {
    const { host } = await setup('2026-12-12T23:59:00Z');
    const run = async () => server.jobs!['rollover']!({ host, instance: null, signal: new AbortController().signal });
    await run();
    expect(snapFor(host, 'i1').date).toBe('2026-12-12');
    host.advance(120_000);
    await run();
    expect(snapFor(host, 'i1').date).toBe('2026-12-13');
  });
});
