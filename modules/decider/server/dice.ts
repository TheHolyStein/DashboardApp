export interface Rng {
  /** Uniform integer in [min, maxExclusive). */
  int(min: number, maxExclusive: number): number;
}

export interface Dice {
  count: number;
  sides: number;
  modifier: number;
}

const RE = /^(\d{1,2})?d(\d{1,4})(?:([+-])(\d{1,4}))?$/;

/** `NdM`, `NdM+K`, `NdM-K`, `dM` (N 1-20, M 2-1000). Case and spaces are ignored. Anything else returns null. */
export function parseDice(input: string): Dice | null {
  const m = RE.exec(input.toLowerCase().replace(/\s+/g, ''));
  if (!m) return null;
  const count = m[1] === undefined ? 1 : Number(m[1]);
  const sides = Number(m[2]);
  if (count < 1 || count > 20 || sides < 2 || sides > 1000) return null;
  const k = m[4] === undefined ? 0 : Number(m[4]);
  return { count, sides, modifier: m[3] === '-' ? -k : k };
}

export const notationOf = (d: Dice): string =>
  `${d.count === 1 ? '' : d.count}d${d.sides}${d.modifier > 0 ? `+${d.modifier}` : d.modifier < 0 ? `${d.modifier}` : ''}`;

export function rollDice(d: Dice, rng: Rng): { rolls: number[]; total: number } {
  const rolls: number[] = [];
  for (let i = 0; i < d.count; i++) rolls.push(rng.int(1, d.sides + 1));
  return { rolls, total: rolls.reduce((a, b) => a + b, 0) + d.modifier };
}

/** Fair rotation: uniformly among members without a turn this cycle; a new cycle starts once everyone had one. */
export function nextTurn(members: string[], used: string[], rng: Rng): { who: string; used: string[]; remaining: number } {
  const had = new Set(used.filter((u) => members.includes(u)));
  let pool = members.filter((m) => !had.has(m));
  if (pool.length === 0) {
    had.clear();
    pool = members;
  }
  const who = pool[rng.int(0, pool.length)] as string;
  had.add(who);
  return { who, used: [...had], remaining: members.length - had.size };
}

/** Turns after a list edit: names that stay keep theirs; with an unchanged count, a renamed member inherits the turn of its position. */
export function carryUsed(oldItems: string[], newItems: string[], used: string[]): string[] {
  const out = new Set(used.filter((u) => newItems.includes(u)));
  if (oldItems.length === newItems.length) {
    oldItems.forEach((old, i) => {
      const next = newItems[i] as string;
      if (used.includes(old) && !newItems.includes(old) && !oldItems.includes(next)) out.add(next);
    });
  }
  return [...out];
}
