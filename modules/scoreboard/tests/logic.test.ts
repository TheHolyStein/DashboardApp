import { describe, expect, it } from 'vitest';
import { leadersOf, playerKey, ranked, statsOf, totalsOf } from '../server/logic.js';

const A = { key: 'u:a', name: 'Ann', userId: 'a' };
const B = { key: 'g:bo', name: 'Bo', userId: null };

describe('scoreboard logic', () => {
  it('keys, totals and leaders', () => {
    expect(playerKey(null, ' Bo ')).toBe('g:bo');
    expect(playerKey('a', 'Ann')).toBe('u:a');
    const totals = totalsOf([A, B], [{ id: '1', n: 1, scores: { 'u:a': 2, 'g:bo': -1 } }, { id: '2', n: 2, scores: { 'u:a': -3 } }]);
    expect(totals).toEqual({ 'u:a': -1, 'g:bo': -1 });
    expect(leadersOf(totals, 'high', 2)).toEqual(['u:a', 'g:bo']);
    expect(leadersOf(totals, 'high', 0)).toEqual([]);
    expect(leadersOf({ x: 1, y: 4 }, 'low', 1)).toEqual(['x']);
  });
  it('ranks by rule', () => {
    expect(ranked([{ total: 1 }, { total: 3 }], 'high').map((r) => r.total)).toEqual([3, 1]);
    expect(ranked([{ total: 1 }, { total: 3 }], 'low').map((r) => r.total)).toEqual([1, 3]);
  });
  it('stats per player and per game name (case-insensitive)', () => {
    const s = statsOf([
      { name: 'Uno', players: [A, B], winners: ['u:a'] },
      { name: 'uno', players: [A, B], winners: ['u:a', 'g:bo'] },
      { name: 'Chess', players: [A, B], winners: ['g:bo'] },
    ]);
    expect(s.overall[0]).toMatchObject({ key: 'u:a', wins: 2, played: 3 });
    expect(s.perGame.map((g) => [g.name, g.played])).toEqual([['uno', 2], ['Chess', 1]]);
    expect(s.perGame[0]!.players[0]).toMatchObject({ wins: 2 });
  });
});
