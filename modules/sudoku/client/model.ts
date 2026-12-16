// Pure client helpers for the sudoku grid: no DOM, no clock.

/** Cells that share a digit with another cell in their row, column or box (indexes 0-80). Empty cells never clash. */
export function conflicts(values: readonly number[]): Set<number> {
  const bad = new Set<number>();
  const groups: number[][] = [];
  for (let k = 0; k < 9; k++) {
    groups.push(Array.from({ length: 9 }, (_, j) => k * 9 + j)); // row k
    groups.push(Array.from({ length: 9 }, (_, j) => j * 9 + k)); // column k
    const r0 = Math.floor(k / 3) * 3;
    const c0 = (k % 3) * 3;
    groups.push(Array.from({ length: 9 }, (_, j) => (r0 + Math.floor(j / 3)) * 9 + c0 + (j % 3))); // box k
  }
  for (const g of groups) {
    const seen = new Map<number, number>();
    for (const i of g) {
      const v = values[i] ?? 0;
      if (v === 0) continue;
      const first = seen.get(v);
      if (first === undefined) seen.set(v, i);
      else {
        bad.add(first);
        bad.add(i);
      }
    }
  }
  return bad;
}

/** The 20 cells that share a row, column or box with `i` (not `i` itself). */
export function peers(i: number): number[] {
  const r = Math.floor(i / 9);
  const c = i % 9;
  const out: number[] = [];
  for (let j = 0; j < 81; j++) {
    if (j === i) continue;
    const jr = Math.floor(j / 9);
    const jc = j % 9;
    if (jr === r || jc === c || (Math.floor(jr / 3) === Math.floor(r / 3) && Math.floor(jc / 3) === Math.floor(c / 3))) out.push(j);
  }
  return out;
}

/** Moves a selection by (dr, dc), stopping at the edges. */
export function move(i: number, dr: number, dc: number): number {
  const r = Math.min(8, Math.max(0, Math.floor(i / 9) + dr));
  const c = Math.min(8, Math.max(0, (i % 9) + dc));
  return r * 9 + c;
}

export const hasNote = (mask: number, digit: number): boolean => (mask & (1 << (digit - 1))) !== 0;
export const toggleNote = (mask: number, digit: number): number => mask ^ (1 << (digit - 1));

/** Puts `digit` into cell `i`: the cell loses its own notes, and the digit leaves the notes of its peers. */
export function place(values: number[], pencil: number[], i: number, digit: number): void {
  values[i] = digit;
  pencil[i] = 0;
  const bit = ~(1 << (digit - 1));
  for (const p of peers(i)) pencil[p] = (pencil[p] ?? 0) & bit;
}

/** The digits noted in a mask, ascending. */
export const notesOf = (mask: number): number[] => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => hasNote(mask, d));

/** 75 -> "1:15", 3725 -> "1:02:05". */
export function mmss(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
