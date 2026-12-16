import type { ModuleDb } from '@dash/contract';
import type { ExpenseLike, Part, SettlementLike } from './split.js';
import { splitAmount } from './split.js';

export interface Expense extends ExpenseLike {
  id: string;
  description: string;
  date: string;
  category: string | null;
  createdBy: string;
  createdAt: string;
}
export interface Settlement extends SettlementLike {
  id: string;
  date: string;
  createdBy: string;
  createdAt: string;
}

interface ExpenseRow {
  id: string;
  description: string;
  amount: number;
  payer: string;
  participants: string;
  shares: string | null;
  date: string;
  category: string | null;
  created_by: string;
  created_at: string;
}
interface SettlementRow {
  id: string;
  from_user: string;
  to_user: string;
  amount: number;
  date: string;
  created_by: string;
  created_at: string;
}

const expenseOf = (r: ExpenseRow): Expense => ({
  id: r.id,
  description: r.description,
  amount: r.amount,
  payer: r.payer,
  participants: JSON.parse(r.participants) as string[],
  shares: r.shares === null ? null : (JSON.parse(r.shares) as number[]),
  date: r.date,
  category: r.category,
  createdBy: r.created_by,
  createdAt: r.created_at,
});
const settlementOf = (r: SettlementRow): Settlement => ({
  id: r.id,
  from: r.from_user,
  to: r.to_user,
  amount: r.amount,
  date: r.date,
  createdBy: r.created_by,
  createdAt: r.created_at,
});

export const allExpenses = (db: ModuleDb): Expense[] =>
  db.all<ExpenseRow>('SELECT * FROM m_expenses_items ORDER BY date DESC, id DESC').map(expenseOf);
export const allSettlements = (db: ModuleDb): Settlement[] =>
  db.all<SettlementRow>('SELECT * FROM m_expenses_settlements ORDER BY date DESC, id DESC').map(settlementOf);
export const getExpense = (db: ModuleDb, id: string): Expense | undefined => {
  const r = db.get<ExpenseRow>('SELECT * FROM m_expenses_items WHERE id = ?', [id]);
  return r ? expenseOf(r) : undefined;
};
export const getSettlement = (db: ModuleDb, id: string): Settlement | undefined => {
  const r = db.get<SettlementRow>('SELECT * FROM m_expenses_settlements WHERE id = ?', [id]);
  return r ? settlementOf(r) : undefined;
};

export type ExpenseInput = Omit<Expense, 'id' | 'createdBy' | 'createdAt'>;

export function insertExpense(db: ModuleDb, id: string, e: ExpenseInput, createdBy: string, createdAt: string): void {
  db.run(
    'INSERT INTO m_expenses_items (id, description, amount, payer, participants, shares, date, category, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, e.description, e.amount, e.payer, JSON.stringify(e.participants), e.shares ? JSON.stringify(e.shares) : null, e.date, e.category, createdBy, createdAt],
  );
}
export function replaceExpense(db: ModuleDb, id: string, e: ExpenseInput): void {
  db.run(
    'UPDATE m_expenses_items SET description = ?, amount = ?, payer = ?, participants = ?, shares = ?, date = ?, category = ? WHERE id = ?',
    [e.description, e.amount, e.payer, JSON.stringify(e.participants), e.shares ? JSON.stringify(e.shares) : null, e.date, e.category, id],
  );
}
export const deleteExpense = (db: ModuleDb, id: string): number => db.run('DELETE FROM m_expenses_items WHERE id = ?', [id]).changes;

export function insertSettlement(db: ModuleDb, id: string, s: Omit<Settlement, 'id' | 'createdBy' | 'createdAt'>, createdBy: string, createdAt: string): void {
  db.run('INSERT INTO m_expenses_settlements (id, from_user, to_user, amount, date, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    id, s.from, s.to, s.amount, s.date, createdBy, createdAt,
  ]);
}
export const deleteSettlement = (db: ModuleDb, id: string): number => db.run('DELETE FROM m_expenses_settlements WHERE id = ?', [id]).changes;

export const partsOf = (e: ExpenseLike): Part[] => splitAmount(e.amount, e.participants, e.shares ?? undefined);

/** Totals of expense amounts (not settlements) dated in `month` (YYYY-MM), per category (null = uncategorized), largest first. */
export function monthTotals(expenses: readonly Expense[], month: string): { month: string; total: number; byCategory: Array<{ category: string | null; cents: number }> } {
  const by = new Map<string | null, number>();
  let total = 0;
  for (const e of expenses) {
    if (!e.date.startsWith(month)) continue;
    total += e.amount;
    by.set(e.category, (by.get(e.category) ?? 0) + e.amount);
  }
  const byCategory = [...by].map(([category, cents]) => ({ category, cents })).sort((a, b) => b.cents - a.cents || String(a.category).localeCompare(String(b.category)));
  return { month, total, byCategory };
}

export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
