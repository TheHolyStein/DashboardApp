import type { HostServices } from '@dash/contract';
import { isCurrency } from '../currency.js';
import { config as configSchema, type Cadence, type Config, type Snapshot, type WireBill, type WirePayment } from '../manifest.js';
import { daysBetween, localDate, safeZone } from './dates.js';
import { totalsOf } from './money.js';

export interface BillRow {
  id: string;
  name: string;
  amount_cents: number;
  currency: string;
  cadence: Cadence;
  next_due: string;
  anchor_day: number;
  category: string;
  autopay: number;
  notes: string;
  active: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface PaymentRow {
  id: string;
  bill_id: string;
  bill_name: string;
  amount_cents: number;
  currency: string;
  due_date: string;
  paid_at: string;
  paid_by: string | null;
}

export const PAYMENT_HISTORY = 100;

export const allBills = (host: HostServices): BillRow[] =>
  host.store.db.all<BillRow>('SELECT * FROM m_bills_bills ORDER BY active DESC, next_due ASC, name ASC, id ASC');

export async function readConfig(host: HostServices): Promise<Config> {
  const parsed = configSchema.safeParse((await host.config<unknown>()) ?? {});
  const c = parsed.success ? parsed.data : configSchema.parse({});
  const code = c.defaultCurrency.toUpperCase();
  return { ...c, defaultCurrency: isCurrency(code) ? code : 'EUR' };
}

/** The household's "home" zone: the first admin's, else the first user's, else UTC. */
export async function homeZone(host: HostServices): Promise<string> {
  const users = await host.users();
  return safeZone((users.find((u) => u.role === 'admin') ?? users[0])?.timeZone);
}

export async function todayOf(host: HostServices): Promise<string> {
  return localDate(host.now(), await homeZone(host));
}

export async function buildSnapshot(host: HostServices): Promise<Snapshot> {
  const users = await host.users();
  const zone = safeZone((users.find((u) => u.role === 'admin') ?? users[0])?.timeZone);
  const today = localDate(host.now(), zone);
  const cfg = await readConfig(host);
  const rows = allBills(host);
  const bills: WireBill[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    amountCents: r.amount_cents,
    currency: r.currency,
    cadence: r.cadence,
    nextDue: r.next_due,
    days: daysBetween(today, r.next_due),
    category: r.category,
    autopay: r.autopay === 1,
    notes: r.notes,
    active: r.active === 1,
  }));
  const payments = host.store.db
    .all<PaymentRow>('SELECT * FROM m_bills_payments ORDER BY paid_at DESC, id DESC LIMIT ?', [PAYMENT_HISTORY])
    .map(
      (p): WirePayment => ({
        id: p.id,
        billId: p.bill_id,
        billName: p.bill_name,
        amountCents: p.amount_cents,
        currency: p.currency,
        dueDate: p.due_date,
        paidAt: p.paid_at,
        paidBy: users.find((u) => u.id === p.paid_by)?.name ?? null,
      }),
    );
  const totals = totalsOf(bills.filter((b) => b.active).map((b) => ({ amountCents: b.amountCents, currency: b.currency, cadence: b.cadence, category: b.category })));
  return { today, defaultCurrency: cfg.defaultCurrency, bills, payments, totals };
}
