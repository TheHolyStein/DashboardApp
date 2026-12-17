/**
 * Pure sudoku generator and solver. A grid is 81 digits (0 = empty), row-major. Everything is deterministic: the same
 * seed text always builds the same puzzle, so a whole household shares the daily puzzle without storing it.
 */

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];
/** The clue count generation aims for; a puzzle never has fewer, and has more only when no further cell can go. */
export const CLUE_TARGET: Record<Difficulty, number> = { easy: 40, medium: 32, hard: 26 };

/** Search nodes one uniqueness check may spend: bounds the work per puzzle on a slow CPU (a few ms). */
const NODE_BUDGET = 5000;

export interface Puzzle {
  /** 81 digits 0-9, 0 = empty. */
  puzzle: number[];
  /** The one solution. Server side only: never sent to a client. */
  solution: number[];
}

/** FNV-1a: text to a 32-bit seed. */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a small seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const row = (i: number): number => (i / 9) | 0;
const col = (i: number): number => i % 9;
const box = (i: number): number => ((row(i) / 3) | 0) * 3 + ((col(i) / 3) | 0);
const ALL = 0x1ff;

const bits = (m: number): number => {
  let n = 0;
  for (; m; m &= m - 1) n++;
  return n;
};

/** Fisher-Yates with the seeded generator. */
function shuffle<T>(items: T[], rnd: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const a = items[i] as T;
    items[i] = items[j] as T;
    items[j] = a;
  }
  return items;
}

/**
 * Backtracking search over bitmasks with the fewest-candidates cell first. Counts solutions up to `limit`; when
 * `rnd` is given the digits are tried in a seeded random order and the first solution is written to `out`.
 */
function search(grid: readonly number[], limit: number, rnd?: () => number, out?: number[], budget = Infinity): number {
  const g = grid.slice();
  const rows = new Array<number>(9).fill(0);
  const cols = new Array<number>(9).fill(0);
  const boxes = new Array<number>(9).fill(0);
  for (let i = 0; i < 81; i++) {
    const v = g[i] ?? 0;
    if (v === 0) continue;
    const m = 1 << (v - 1);
    if ((rows[row(i)]! | cols[col(i)]! | boxes[box(i)]!) & m) return 0; // the givens already clash
    rows[row(i)]! |= m;
    cols[col(i)]! |= m;
    boxes[box(i)]! |= m;
  }
  let found = 0;
  let nodes = 0;
  const go = (): void => {
    if (++nodes > budget) {
      found = limit; // out of budget: report "not provably unique", which keeps the clue
      return;
    }
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i] !== 0) continue;
      const free = ~(rows[row(i)]! | cols[col(i)]! | boxes[box(i)]!) & ALL;
      const n = bits(free);
      if (n < bestCount) {
        best = i;
        bestMask = free;
        bestCount = n;
        if (n <= 1) break;
      }
    }
    if (best < 0) {
      found++;
      if (out && found === 1) for (let i = 0; i < 81; i++) out[i] = g[i] ?? 0;
      return;
    }
    if (bestCount === 0) return;
    const digits: number[] = [];
    for (let d = 0; d < 9; d++) if (bestMask & (1 << d)) digits.push(d);
    if (rnd) shuffle(digits, rnd);
    const r = row(best);
    const c = col(best);
    const b = box(best);
    for (const d of digits) {
      const m = 1 << d;
      g[best] = d + 1;
      rows[r]! |= m;
      cols[c]! |= m;
      boxes[b]! |= m;
      go();
      rows[r]! &= ~m;
      cols[c]! &= ~m;
      boxes[b]! &= ~m;
      g[best] = 0;
      if (found >= limit) return;
    }
  };
  go();
  return found;
}

/** How many solutions the grid has, counting no further than `limit` (default 2: "unique or not"). Past `budget` search nodes it answers `limit`. */
export function countSolutions(grid: readonly number[], limit = 2, budget = Infinity): number {
  return search(grid, limit, undefined, undefined, budget);
}

/** The solution of a grid with exactly one solution, or null. */
export function solve(grid: readonly number[]): number[] | null {
  const out = new Array<number>(81).fill(0);
  return search(grid, 1, undefined, out) === 1 ? out : null;
}

/** True when every cell is filled and no row, column or box repeats a digit. */
export function isValidSolution(grid: readonly number[]): boolean {
  if (grid.length !== 81) return false;
  const rows = new Array<number>(9).fill(0);
  const cols = new Array<number>(9).fill(0);
  const boxes = new Array<number>(9).fill(0);
  for (let i = 0; i < 81; i++) {
    const v = grid[i] ?? 0;
    if (v < 1 || v > 9) return false;
    const m = 1 << (v - 1);
    if ((rows[row(i)]! | cols[col(i)]! | boxes[box(i)]!) & m) return false;
    rows[row(i)]! |= m;
    cols[col(i)]! |= m;
    boxes[box(i)]! |= m;
  }
  return true;
}

/** Builds the puzzle for a seed text and a clue target: random full grid, then seeded-order removal keeping uniqueness. */
export function generate(seedText: string, clueTarget: number): Puzzle {
  const rnd = mulberry32(seedOf(seedText));
  const solution = new Array<number>(81).fill(0);
  search(new Array<number>(81).fill(0), 1, rnd, solution);
  const puzzle = solution.slice();
  let clues = 81;
  for (const i of shuffle(Array.from({ length: 81 }, (_, k) => k), rnd)) {
    if (clues <= clueTarget) break;
    const keep = puzzle[i] ?? 0;
    puzzle[i] = 0;
    if (countSolutions(puzzle, 2, NODE_BUDGET) === 1) clues--;
    else puzzle[i] = keep;
  }
  return { puzzle, solution };
}

/** The daily puzzle: seeded from `YYYY-MM-DD:<difficulty>`. */
export function dailyPuzzle(date: string, difficulty: Difficulty): Puzzle {
  return generate(`${date}:${difficulty}`, CLUE_TARGET[difficulty]);
}

export const toText = (grid: readonly number[]): string => grid.join('');
export const fromText = (text: string): number[] => Array.from(text, (c) => Number(c));
