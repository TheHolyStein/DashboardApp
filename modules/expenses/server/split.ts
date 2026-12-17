/** Pure money logic: integer cents only, no floats, deterministic. */

export interface Part {
  userId: string;
  cents: number;
}

/**
 * Splits `amount` cents among participants by integer weights (largest remainder; ties go to the earlier participant),
 * so the parts always add up to `amount` exactly. Equal split = all weights 1.
 */
export function splitAmount(amount: number, userIds: readonly string[], weights?: readonly number[]): Part[] {
  const w = userIds.map((_, i) => weights?.[i] ?? 1);
  const total = w.reduce((a, b) => a + b, 0);
  if (userIds.length === 0 || total <= 0) return [];
  const base = w.map((x) => Math.floor((amount * x) / total));
  const rest = w.map((x, i) => amount * x - (base[i] ?? 0) * total);
  let left = amount - base.reduce((a, b) => a + b, 0);
  const order = rest.map((r, i) => ({ r, i })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    base[i] = (base[i] ?? 0) + 1;
    left--;
  }
  return userIds.map((userId, i) => ({ userId, cents: base[i] ?? 0 }));
}

export interface ExpenseLike {
  amount: number;
  payer: string;
  participants: string[];
  shares: number[] | null;
}
export interface SettlementLike {
  from: string;
  to: string;
  amount: number;
}

/** Net balance per user id: positive = is owed, negative = owes. Sums to zero. */
export function balancesOf(expenses: readonly ExpenseLike[], settlements: readonly SettlementLike[]): Map<string, number> {
  const out = new Map<string, number>();
  const add = (id: string, cents: number): void => void out.set(id, (out.get(id) ?? 0) + cents);
  for (const e of expenses) {
    add(e.payer, e.amount);
    for (const p of splitAmount(e.amount, e.participants, e.shares ?? undefined)) add(p.userId, -p.cents);
  }
  for (const s of settlements) {
    add(s.from, s.amount);
    add(s.to, -s.amount);
  }
  return out;
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

/** Greedy minimal transfers: the largest debtor pays the largest creditor, repeated. Ties keep the input order. */
export function settleUp(balances: ReadonlyMap<string, number>): Transfer[] {
  const debtors = [...balances].filter(([, c]) => c < 0).map(([id, c]) => ({ id, c: -c }));
  const creditors = [...balances].filter(([, c]) => c > 0).map(([id, c]) => ({ id, c }));
  const out: Transfer[] = [];
  const largest = (xs: Array<{ id: string; c: number }>) => xs.reduce((best, x) => (x.c > best.c ? x : best));
  while (debtors.some((d) => d.c > 0) && creditors.some((c) => c.c > 0)) {
    const d = largest(debtors);
    const c = largest(creditors);
    const amount = Math.min(d.c, c.c);
    out.push({ from: d.id, to: c.id, amount });
    d.c -= amount;
    c.c -= amount;
  }
  return out;
}
