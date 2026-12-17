import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { config as configSchema, type BalanceRow, type Snapshot } from '../manifest.js';
import {
  allExpenses,
  allSettlements,
  deleteExpense,
  deleteSettlement,
  getExpense,
  getSettlement,
  insertExpense,
  insertSettlement,
  monthTotals,
  partsOf,
  previousMonth,
  replaceExpense,
  type Expense,
  type ExpenseInput,
  type Settlement,
} from './data.js';
import { balancesOf, settleUp } from './split.js';

type User = Awaited<ReturnType<HostServices['users']>>[number];
type Caller = { id: string; role: 'admin' | 'member' };

const DUPLICATE_MS = 10_000;
const MAX_CENTS = 1_000_000_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const back = new Date(Date.UTC(y, mo - 1, d));
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d;
}

/** The calendar day of an instant in an IANA zone (en-CA formats as YYYY-MM-DD). */
export function dayOf(instant: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

const DateField = z.string().refine(isDate, 'not a calendar date (YYYY-MM-DD)');
const Id = z.string().min(1).max(64);
const Cents = z.number().int().min(1).max(MAX_CENTS);

const ExpenseBody = z
  .object({
    description: z.string().trim().min(1).max(80),
    amount: Cents,
    payer: Id.optional(),
    participants: z.array(Id).min(1).max(50),
    split: z.enum(['equal', 'shares']).default('equal'),
    shares: z.array(z.number().int().min(1).max(1000)).optional(),
    date: DateField.optional(),
    category: z.string().trim().max(30).nullish(),
  })
  .superRefine((b, ctx) => {
    if (new Set(b.participants).size !== b.participants.length) ctx.addIssue({ code: 'custom', message: 'duplicate participant', path: ['participants'] });
    if (b.split === 'shares' && b.shares?.length !== b.participants.length) ctx.addIssue({ code: 'custom', message: 'one share per participant', path: ['shares'] });
  });

const SettlementBody = z
  .object({ from: Id, to: Id, amount: Cents, date: DateField.optional() })
  .refine((b) => b.from !== b.to, 'from and to must differ');

const ListQuery = z.object({
  q: z.string().trim().max(80).optional(),
  user: Id.optional(),
  payer: Id.optional(),
  category: z.string().trim().max(30).optional(),
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
});

const settingsOf = async (host: HostServices) => {
  try {
    const parsed = configSchema.safeParse(await host.config());
    return parsed.success ? parsed.data : configSchema.parse({});
  } catch {
    return configSchema.parse({});
  }
};

const zoneOf = (users: User[], id: string): string => users.find((u) => u.id === id)?.timeZone ?? 'UTC';
const canChange = (who: Caller, createdBy: string): boolean => who.role === 'admin' || who.id === createdBy;

function balanceRows(users: User[], expenses: Expense[], settlements: Settlement[]): { rows: BalanceRow[]; map: Map<string, number> } {
  const map = balancesOf(expenses, settlements);
  const rows: BalanceRow[] = users.map((u) => ({ userId: u.id, name: u.name, cents: map.get(u.id) ?? 0 }));
  // A removed user who still has an open balance stays visible so the household sums to zero.
  for (const [id, cents] of map) if (!users.some((u) => u.id === id) && cents !== 0) rows.push({ userId: id, name: id, cents });
  return { rows, map };
}

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('expenses: setup has not run');
    return pusher;
  };

  async function pushSnapshot(host: HostServices): Promise<void> {
    try {
      const [users, cfg] = [await host.users(), await settingsOf(host)];
      const expenses = allExpenses(host.store.db);
      const { rows } = balanceRows(users, expenses, allSettlements(host.store.db));
      const first = expenses[0];
      const data: Snapshot = {
        currency: cfg.currency,
        balances: rows,
        last: first
          ? { description: first.description, amount: first.amount, payerName: users.find((u) => u.id === first.payer)?.name ?? first.payer, date: first.date }
          : null,
        count: expenses.length,
      };
      pusherOf().push(null, data);
    } catch (err) {
      host.log.error('expenses: pushing the snapshot failed', { err: String(err) });
    }
  }

  /** Ids must be household users. Payer defaults to the caller; the date to the caller's local today. */
  function toInput(host: HostServices, users: User[], who: Caller, b: z.infer<typeof ExpenseBody>, keep: readonly string[] = []): ExpenseInput {
    const ids = new Set([...users.map((u) => u.id), ...keep]); // `keep`: ids already on the expense being edited (removed users)
    const payer = b.payer ?? who.id;
    for (const id of [payer, ...b.participants]) if (!ids.has(id)) throw new DashError('invalid', `unknown user ${id}`);
    return {
      description: b.description,
      amount: b.amount,
      payer,
      participants: b.participants,
      shares: b.split === 'shares' ? (b.shares ?? null) : null,
      date: b.date ?? dayOf(host.now(), zoneOf(users, who.id)),
      category: b.category ? b.category : null,
    };
  }

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_expenses_items (
        id TEXT PRIMARY KEY,
        description TEXT NOT NULL,
        amount INTEGER NOT NULL,
        payer TEXT NOT NULL,
        participants TEXT NOT NULL,
        shares TEXT,
        date TEXT NOT NULL,
        category TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX m_expenses_items_date ON m_expenses_items (date);
      CREATE TABLE m_expenses_settlements (
        id TEXT PRIMARY KEY,
        from_user TEXT NOT NULL,
        to_user TEXT NOT NULL,
        amount INTEGER NOT NULL,
        date TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );`,
      },
    ],
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    routes(r, host) {
      const db = host.store.db;
      const wire = (e: Expense, who: Caller) => ({
        id: e.id,
        description: e.description,
        amount: e.amount,
        payer: e.payer,
        participants: e.participants,
        shares: e.shares,
        parts: partsOf(e),
        date: e.date,
        category: e.category,
        mine: e.createdBy === who.id,
        canEdit: canChange(who, e.createdBy),
      });

      r.get('/me', { level: 'view' }, (req) => ({ userId: req.user.id, isAdmin: req.user.role === 'admin' }));

      r.get('/overview', { level: 'view' }, async (req) => {
        const [users, cfg] = [await host.users(), await settingsOf(host)];
        const expenses = allExpenses(db);
        const settlements = allSettlements(db);
        const { rows, map } = balanceRows(users, expenses, settlements);
        const month = dayOf(host.now(), zoneOf(users, req.user.id)).slice(0, 7);
        return {
          currency: cfg.currency,
          me: req.user.id,
          users: users.map((u) => ({ id: u.id, name: u.name })),
          balances: rows,
          transfers: settleUp(map),
          totals: { current: monthTotals(expenses, month), previous: monthTotals(expenses, previousMonth(month)) },
          categories: [...new Set(expenses.map((e) => e.category).filter((c): c is string => c !== null))].sort(),
          settlements: settlements.slice(0, 20).map((s) => ({ id: s.id, from: s.from, to: s.to, amount: s.amount, date: s.date, canDelete: canChange(req.user, s.createdBy) })),
        };
      });

      r.get('/expenses', { level: 'view', query: ListQuery }, (req) => {
        const f = req.query;
        const q = f.q?.toLowerCase();
        const items = allExpenses(db)
          .filter(
            (e) =>
              (!q || e.description.toLowerCase().includes(q)) &&
              (!f.payer || e.payer === f.payer) &&
              (!f.user || e.participants.includes(f.user) || e.payer === f.user) &&
              (!f.category || e.category === f.category) &&
              (!f.month || e.date.startsWith(f.month)),
          )
          .slice(0, 200);
        return { items: items.map((e) => wire(e, req.user)) };
      });

      r.post('/expenses', { level: 'edit', body: ExpenseBody }, async (req) => {
        const input = toInput(host, await host.users(), req.user, req.body);
        const id = newId(host.now());
        insertExpense(db, id, input, req.user.id, host.now().toISOString());
        await pushSnapshot(host);
        return { id };
      });

      r.put('/expenses/:id', { level: 'edit', body: ExpenseBody }, async (req) => {
        const id = req.params['id'] ?? '';
        const cur = getExpense(db, id);
        if (!cur) throw new DashError('not_found', 'Not found');
        if (!canChange(req.user, cur.createdBy)) throw new DashError('forbidden', 'Only the creator or an admin may change this expense');
        replaceExpense(db, id, toInput(host, await host.users(), req.user, req.body, [cur.payer, ...cur.participants]));
        await pushSnapshot(host);
        return undefined;
      });

      r.delete('/expenses/:id', { level: 'edit' }, async (req) => {
        const id = req.params['id'] ?? '';
        const cur = getExpense(db, id);
        if (!cur) throw new DashError('not_found', 'Not found');
        if (!canChange(req.user, cur.createdBy)) throw new DashError('forbidden', 'Only the creator or an admin may delete this expense');
        deleteExpense(db, id);
        await pushSnapshot(host);
        return undefined;
      });

      r.post('/settlements', { level: 'edit', body: SettlementBody }, async (req) => {
        const users = await host.users();
        // Removed users with an open balance must stay settleable: anyone who appears in the stored data is accepted.
        const ids = new Set([...users.map((u) => u.id), ...balancesOf(allExpenses(db), allSettlements(db)).keys()]);
        for (const id of [req.body.from, req.body.to]) if (!ids.has(id)) throw new DashError('invalid', `unknown user ${id}`);
        // A double tap: an identical settlement within the last 10 s is the same one.
        const cutoff = host.now().getTime() - DUPLICATE_MS;
        const dup = allSettlements(db).find(
          (x) => x.from === req.body.from && x.to === req.body.to && x.amount === req.body.amount && Date.parse(x.createdAt) > cutoff,
        );
        if (dup) return { id: dup.id };
        const id = newId(host.now());
        insertSettlement(db, id, { from: req.body.from, to: req.body.to, amount: req.body.amount, date: req.body.date ?? dayOf(host.now(), zoneOf(users, req.user.id)) }, req.user.id, host.now().toISOString());
        await pushSnapshot(host);
        return { id };
      });

      r.delete('/settlements/:id', { level: 'edit' }, async (req) => {
        const id = req.params['id'] ?? '';
        const cur = getSettlement(db, id);
        if (!cur) throw new DashError('not_found', 'Not found');
        if (!canChange(req.user, cur.createdBy)) throw new DashError('forbidden', 'Only the creator or an admin may delete this settlement');
        deleteSettlement(db, id);
        await pushSnapshot(host);
        return undefined;
      });
    },
  });
}

export default createServer();
