import { z } from 'zod';
import { DashError, type HostServices, type QueryArgs, type QueryCtx, type QueryResult } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import { currencyDigits, isCurrency } from '../currency.js';
import manifest, { CADENCES } from '../manifest.js';
import { advance, daysBetween, isValidDate, localDate, localHour, midnightMs, parseYmd, safeZone } from './dates.js';
import { allBills, buildSnapshot, homeZone, readConfig, type BillRow } from './store.js';

const REMIND_HOUR = 8;
const REMINDED_KEY = 'reminded';
const MAX_CENTS = 1_000_000_000_00;
const MAX_OCCURRENCES = 400;

const DateStr = z.string().refine(isValidDate, 'Not a valid date (YYYY-MM-DD)');
const Currency = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/)
  .transform((s) => s.toUpperCase())
  .refine(isCurrency, 'Unknown currency code');
const Fields = z.object({
  name: z.string().trim().min(1).max(80),
  amountCents: z.number().int().min(0).max(MAX_CENTS),
  currency: Currency.optional(),
  cadence: z.enum(CADENCES),
  nextDue: DateStr,
  category: z.string().trim().max(40).optional(),
  autopay: z.boolean().optional(),
  notes: z.string().trim().max(500).optional(),
  active: z.boolean().optional(),
});
const Patch = Fields.partial();
const Pay = z.object({ dueDate: DateStr, amountCents: z.number().int().min(0).max(MAX_CENTS).optional() });

const formatMoney = (cents: number, currency: string): string => {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).format(cents / 10 ** currencyDigits(currency));
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
};

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  /** After a change: snapshot to everyone, and tell calendar-like consumers that `dated.items` changed. */
  const afterChange = async (host: HostServices): Promise<void> => {
    try {
      host.bus.publish('query.changed', { name: 'dated.items', source: 'bills' });
    } catch (err) {
      host.log.error('bills: publishing an event failed', { err: String(err) });
    }
    try {
      pusherOf().push(null, await buildSnapshot(host));
    } catch (err) {
      host.log.error('bills: refreshing the snapshot failed', { err: String(err) });
    }
  };

  async function answerDated(ctx: QueryCtx, args: QueryArgs<'dated.items'>, host: HostServices): Promise<Array<QueryResult<'dated.items'>>> {
    const from = Date.parse(args.from);
    const to = Date.parse(args.to);
    if (Number.isNaN(from) || Number.isNaN(to)) return [];
    const users = await host.users();
    const tz = safeZone(users.find((u) => u.id === ctx.userId)?.timeZone);
    const out: Array<QueryResult<'dated.items'>> = [];
    for (const bill of allBills(host)) {
      if (bill.active !== 1) continue;
      let due = bill.next_due;
      for (let i = 0; i < MAX_OCCURRENCES; i++) {
        const at = midnightMs(due, tz);
        if (at >= to) break;
        if (at >= from) {
          out.push({
            id: `${bill.id}:${due}`,
            kind: 'bill',
            title: bill.name,
            start: new Date(at).toISOString(),
            end: null,
            allDay: true,
            icon: null,
            color: null,
            done: null,
            createdBy: null,
            creatorLabel: null,
            href: `?p=calendar&pp.view=day&pp.date=${due}`,
            toggleUrl: null,
          });
        }
        due = advance(due, bill.cadence, bill.anchor_day);
      }
    }
    return out.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  }

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_bills_bills (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        currency TEXT NOT NULL,
        cadence TEXT NOT NULL,
        next_due TEXT NOT NULL,
        anchor_day INTEGER NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        autopay INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX m_bills_bills_due ON m_bills_bills (next_due);
      CREATE TABLE m_bills_payments (
        id TEXT PRIMARY KEY,
        bill_id TEXT NOT NULL,
        bill_name TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        currency TEXT NOT NULL,
        due_date TEXT NOT NULL,
        paid_at TEXT NOT NULL,
        paid_by TEXT
      );
      CREATE INDEX m_bills_payments_bill ON m_bills_payments (bill_id, paid_at);
      CREATE INDEX m_bills_payments_paid ON m_bills_payments (paid_at);`,
      },
    ],
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    answer: { 'dated.items': answerDated },

    jobs: {
      // Hourly: from 08:00 (household zone) notifies bills due in `remindDays` days and on the due day (not autopay,
      // active), once per bill + due date, then refreshes the snapshot (days left change at midnight).
      remind: async ({ host, signal }) => {
        const cfg = await abortable(signal, readConfig(host));
        const zone = await abortable(signal, homeZone(host));
        const now = host.now();
        const today = localDate(now, zone);
        const saved = (await abortable(signal, host.store.get<Record<string, string>>(REMINDED_KEY))) ?? {};
        const sent = new Map(Object.entries(saved));
        let changed = false;
        if (localHour(now, zone) >= REMIND_HOUR) {
          for (const bill of allBills(host)) {
            if (bill.active !== 1 || bill.autopay === 1) continue;
            const left = daysBetween(today, bill.next_due);
            const kind = left < 0 ? 'overdue' : left === 0 ? 'due' : left <= cfg.remindDays ? 'soon' : null;
            if (kind === null) continue;
            const key = `${bill.id}:${bill.next_due}:${kind}`;
            if (sent.has(key)) continue;
            sent.set(key, bill.next_due);
            changed = true;
            host.notify({
              level: kind === 'overdue' ? 'warn' : 'info',
              title: kind === 'due' ? `Bill due today: ${bill.name}` : kind === 'overdue' ? `Bill overdue: ${bill.name}` : `Bill due in ${left} days: ${bill.name}`,
              titleKey: kind === 'due' ? 'm.bills.notify.today' : kind === 'overdue' ? 'm.bills.notify.overdue' : 'm.bills.notify.soon',
              body: formatMoney(bill.amount_cents, bill.currency),
              bodyKey: 'm.bills.notify.amount',
              vars: { name: bill.name, days: left, amount: formatMoney(bill.amount_cents, bill.currency) },
              dedupeKey: `bills:${key}`,
            });
          }
        }
        // Forget a reminder once its bill was paid, moved or deleted (the key no longer names a current bill + due date).
        const current = new Set(allBills(host).map((b) => `${b.id}:${b.next_due}`));
        for (const key of [...sent.keys()]) {
          if (!current.has(key.slice(0, key.lastIndexOf(':')))) {
            sent.delete(key);
            changed = true;
          }
        }
        if (changed) await abortable(signal, host.store.set(REMINDED_KEY, Object.fromEntries(sent)));
        pusherOf().push(null, await abortable(signal, buildSnapshot(host)));
      },
    },

    routes(r, host) {
      const find = (id: string | undefined): BillRow => {
        const row = host.store.db.get<BillRow>('SELECT * FROM m_bills_bills WHERE id = ?', [id ?? '']);
        if (!row) throw new DashError('not_found', 'Not found');
        return row;
      };

      r.get('/bills', { level: 'view' }, () => buildSnapshot(host));

      r.post('/bills', { level: 'edit', body: Fields }, async (req) => {
        const b = req.body;
        const cfg = await readConfig(host);
        const id = newId(host.now());
        const nowIso = host.now().toISOString();
        host.store.db.run(
          `INSERT INTO m_bills_bills (id, name, amount_cents, currency, cadence, next_due, anchor_day, category, autopay, notes, active, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id, b.name, b.amountCents, b.currency ?? cfg.defaultCurrency, b.cadence, b.nextDue, parseYmd(b.nextDue)?.d ?? 1,
            b.category ?? '', b.autopay ? 1 : 0, b.notes ?? '', b.active === false ? 0 : 1, req.user.id, nowIso, nowIso,
          ],
        );
        await afterChange(host);
        return { id };
      });

      r.patch('/bills/:id', { level: 'edit', body: Patch }, async (req) => {
        const row = find(req.params['id']);
        const b = req.body;
        host.store.db.run(
          `UPDATE m_bills_bills SET name = ?, amount_cents = ?, currency = ?, cadence = ?, next_due = ?, anchor_day = ?, category = ?,
             autopay = ?, notes = ?, active = ?, updated_at = ? WHERE id = ?`,
          [
            b.name ?? row.name, b.amountCents ?? row.amount_cents, b.currency ?? row.currency, b.cadence ?? row.cadence,
            b.nextDue ?? row.next_due, b.nextDue && b.nextDue !== row.next_due ? (parseYmd(b.nextDue)?.d ?? row.anchor_day) : row.anchor_day,
            b.category ?? row.category, b.autopay === undefined ? row.autopay : b.autopay ? 1 : 0, b.notes ?? row.notes,
            b.active === undefined ? row.active : b.active ? 1 : 0, host.now().toISOString(), row.id,
          ],
        );
        await afterChange(host);
        return undefined;
      });

      r.delete('/bills/:id', { level: 'edit' }, async (req) => {
        const id = req.params['id'] ?? '';
        host.store.db.transaction(() => {
          host.store.db.run('DELETE FROM m_bills_payments WHERE bill_id = ?', [id]);
          host.store.db.run('DELETE FROM m_bills_bills WHERE id = ?', [id]);
        });
        await afterChange(host);
        return undefined;
      });

      // Records who paid what and advances the due date by one period (the day-of-month anchor survives short months).
      r.post('/bills/:id/pay', { level: 'edit', body: Pay }, async (req) => {
        const row = find(req.params['id']);
        if (req.body.dueDate !== row.next_due) throw new DashError('conflict', 'This bill was already paid or changed');
        const next = advance(row.next_due, row.cadence, row.anchor_day);
        host.store.db.transaction(() => {
          host.store.db.run(
            'INSERT INTO m_bills_payments (id, bill_id, bill_name, amount_cents, currency, due_date, paid_at, paid_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [newId(host.now()), row.id, row.name, req.body.amountCents ?? row.amount_cents, row.currency, row.next_due, host.now().toISOString(), req.user.id],
          );
          host.store.db.run('UPDATE m_bills_bills SET next_due = ?, updated_at = ? WHERE id = ?', [next, host.now().toISOString(), row.id]);
        });
        await afterChange(host);
        return { nextDue: next };
      });
    },
  });
}

export default createServer();
