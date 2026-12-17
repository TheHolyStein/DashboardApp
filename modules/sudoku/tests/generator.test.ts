import { describe, expect, it } from 'vitest';
import { CLUE_TARGET, DIFFICULTIES, countSolutions, dailyPuzzle, fromText, isValidSolution, mulberry32, seedOf, solve, toText } from '../server/generator.js';

const clues = (g: number[]): number => g.filter((v) => v !== 0).length;

describe('prng', () => {
  it('is deterministic per seed and in [0, 1)', () => {
    const a = mulberry32(seedOf('2026-12-12:easy'));
    const b = mulberry32(seedOf('2026-12-12:easy'));
    const xs = Array.from({ length: 50 }, () => a());
    expect(xs).toEqual(Array.from({ length: 50 }, () => b()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(seedOf('a')).not.toBe(seedOf('b'));
  });
});

describe('daily puzzle', () => {
  for (const difficulty of DIFFICULTIES) {
    it(`${difficulty}: unique solution, valid solution, clue target, fast`, () => {
      const t0 = performance.now();
      const { puzzle, solution } = dailyPuzzle('2026-12-12', difficulty);
      const ms = performance.now() - t0;
      expect(ms).toBeLessThan(1000);
      expect(isValidSolution(solution)).toBe(true);
      expect(countSolutions(puzzle, 2)).toBe(1);
      expect(solve(puzzle)).toEqual(solution);
      puzzle.forEach((v, i) => {
        if (v !== 0) expect(v).toBe(solution[i]);
      });
      expect(clues(puzzle)).toBeGreaterThanOrEqual(CLUE_TARGET[difficulty]);
      expect(clues(puzzle)).toBeLessThanOrEqual(CLUE_TARGET[difficulty] + 4);
    });
  }

  it('is the same for the same date and difficulty, different otherwise', () => {
    expect(dailyPuzzle('2026-12-12', 'easy')).toEqual(dailyPuzzle('2026-12-12', 'easy'));
    expect(toText(dailyPuzzle('2026-12-12', 'easy').puzzle)).not.toBe(toText(dailyPuzzle('2026-12-13', 'easy').puzzle));
    expect(toText(dailyPuzzle('2026-12-12', 'easy').solution)).not.toBe(toText(dailyPuzzle('2026-12-12', 'hard').solution));
  });

  it('holds across many dates (uniqueness and speed)', () => {
    for (let d = 1; d <= 20; d++) {
      const { puzzle } = dailyPuzzle(`2027-01-${String(d).padStart(2, '0')}`, 'hard');
      expect(countSolutions(puzzle, 2)).toBe(1);
    }
  });
});

describe('solver', () => {
  it('counts 2 for an empty grid limit 2, 0 for clashing givens, and validates grids', () => {
    expect(countSolutions(new Array<number>(81).fill(0), 2)).toBe(2);
    const bad = new Array<number>(81).fill(0);
    bad[0] = 5;
    bad[1] = 5;
    expect(countSolutions(bad)).toBe(0);
    expect(isValidSolution(new Array<number>(81).fill(1))).toBe(false);
    expect(fromText('0123456789'.slice(0, 9).padEnd(81, '0'))).toHaveLength(81);
  });
});
