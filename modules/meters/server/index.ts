import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, {
  METER_KINDS,
  config as configSchema,
  type Config,
  type MeterKind,
  type Overview,
  type Snapshot,
  type TileMeter,
  type WireMeter,
  type WireReading,
} from '../manifest.js';
import { analyse, deltasOf, type Rd } from './analysis.js';
import { formatScaled, parseScaled } from './decimal.js';
import { isZone, localParts, monthStart } from './zone.js';

const REMINDED_KEY = 'reminded';
const REMIND_HOUR = 9;
const MAX_METERS = 20;
const MAX_READINGS_SHOWN = 50;
const MAX_READINGS = 5000;
/** The view needs 12 months and a 365-day window before the newest reading; older readings are not loaded. */
const LOOKBACK_MS = 800 * 86_400_000;

const Value = z.string().trim().refine((v) => parseScaled(v, 3) !== null, 'not a number with at most 3 decimals');
const Price = z.string().trim().refine((v) => parseScaled(v, 4) !== null, 'not an amount with at most 4 decimals');
const Fee = z.string().trim().refine((v) => parseScaled(v, 2) !== null, 'not an amount with at most 2 decimals');

const NewMeter = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(METER_KINDS),
  unit: z.string().trim().min(1).max(16),
  price: Price.nullable().optional(),
  baseFee: Fee.optional(),
});
const PatchMeter = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  kind: z.enum(METER_KINDS).optional(),
  unit: z.string().trim().min(1).max(16).optional(),
  price: Price.nullable().optional(),
  baseFee: Fee.optional(),
});
const NewReading = z.object({
  value: Value,
  at: z.iso.datetime({ offset: true }).optional(),
  replaced: z.boolean().default(false),
});

interface MeterRow {
  id: string;
  name: string;
  kind: MeterKind;
  unit: string;
  price_e4: number | null;
  base_fee_cents: number;
}
interface ReadingRow {
  id: string;
  meter_id: string;
  at: string;
  value_milli: number;
  user_name: string;
  replaced: number;
}

const toRd = (r: ReadingRow): Rd => ({ id: r.id, atMs: Date.parse(r.at), milli: r.value_milli, replaced: r.replaced === 1 });

function createServer() {
  let pusher: SnapshotPusher | undefined;
  let reminded: string | null = null;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('meters: setup has not run');
    return pusher;
  };

  const configOf = async (host: HostServices): Promise<Config> => {
    const parsed = configSchema.safeParse(await host.config());
    return parsed.success ? parsed.data : configSchema.parse({});
  };
  /** Household zone: config, else the first admin's zone, else UTC (invalid zones fall back the same way). */
  const zoneOf = async (host: HostServices, cfg: Config): Promise<string> => {
    if (cfg.timeZone && isZone(cfg.timeZone)) return cfg.timeZone;
    const admin = (await host.users()).find((u) => u.role === 'admin');
    return admin && isZone(admin.timeZone) ? admin.timeZone : 'UTC';
  };

  const allMeters = (host: HostServices): MeterRow[] =>
    host.store.db.all<MeterRow>('SELECT id, name, kind, unit, price_e4, base_fee_cents FROM m_meters_meters ORDER BY created_at, id');
  const COLS = 'id, meter_id, at, value_milli, user_name, replaced';
  /** Readings the view needs: everything since the lookback cut, plus the one before it as baseline. */
  const readingsOf = (host: HostServices, meterId: string, nowMs?: number): ReadingRow[] => {
    const db = host.store.db;
    if (nowMs === undefined) {
      return db.all<ReadingRow>(`SELECT ${COLS} FROM m_meters_readings WHERE meter_id = ? ORDER BY at, created_at, id`, [meterId]);
    }
    const newest = db.get<{ at: string }>('SELECT at FROM m_meters_readings WHERE meter_id = ? ORDER BY at DESC LIMIT 1', [meterId]);
    if (!newest) return [];
    const cut = new Date(Math.min(nowMs - LOOKBACK_MS, Date.parse(newest.at) - 366 * 86_400_000)).toISOString();
    return db.all<ReadingRow>(
      `SELECT ${COLS} FROM m_meters_readings WHERE meter_id = ? AND at >= COALESCE((SELECT MAX(at) FROM m_meters_readings WHERE meter_id = ? AND at < ?), ?) ORDER BY at, created_at, id`,
      [meterId, meterId, cut, cut],
    );
  };
  const meterOrThrow = (host: HostServices, id: string | undefined): MeterRow => {
    const m = host.store.db.get<MeterRow>(
      'SELECT id, name, kind, unit, price_e4, base_fee_cents FROM m_meters_meters WHERE id = ?',
      [id ?? ''],
    );
    if (!m) throw new DashError('not_found', 'Not found');
    return m;
  };

  const tileOf = (m: MeterRow, rows: ReadingRow[], monthMilli: number | null): TileMeter => {
    const last = rows[rows.length - 1];
    return {
      id: m.id,
      name: m.name,
      kind: m.kind,
      unit: m.unit,
      latestAt: last?.at ?? null,
      latestMilli: last?.value_milli ?? null,
      monthMilli,
    };
  };
  const pricing = (m: MeterRow) => ({ priceE4: m.price_e4, baseFeeCents: m.base_fee_cents });

  const buildOverview = async (host: HostServices): Promise<Overview> => {
    const cfg = await configOf(host);
    const zone = await zoneOf(host, cfg);
    const nowMs = host.now().getTime();
    const meters: WireMeter[] = allMeters(host).map((m) => {
      const rows = readingsOf(host, m.id, nowMs);
      const rds = rows.map(toRd);
      const a = analyse(rds, pricing(m), nowMs, zone);
      const deltas = deltasOf(rds);
      const readings: WireReading[] = rows
        .map((r, i) => ({
          id: r.id,
          at: r.at,
          value: formatScaled(r.value_milli, 3),
          who: r.user_name,
          replaced: r.replaced === 1,
          deltaMilli: deltas[i] ?? null,
        }))
        .reverse()
        .slice(0, MAX_READINGS_SHOWN);
      return {
        ...tileOf(m, rows, a.monthMilli),
        price: m.price_e4 === null ? null : formatScaled(m.price_e4, 4),
        baseFee: formatScaled(m.base_fee_cents, 2, 2),
        months: a.months,
        avgPerDayMilli: a.avgPerDayMilli,
        projectedYearMilli: a.projectedYearMilli,
        projectedYearCostCents: a.projectedYearCostCents,
        basisDays: a.basisDays,
        readings,
      };
    });
    return { currency: cfg.currency, timeZone: zone, meters };
  };

  const pushSnapshot = async (host: HostServices): Promise<void> => {
    const o = await buildOverview(host);
    const snap: Snapshot = {
      currency: o.currency,
      meters: o.meters.map((m) => ({
        id: m.id,
        name: m.name,
        kind: m.kind,
        unit: m.unit,
        latestAt: m.latestAt,
        latestMilli: m.latestMilli,
        monthMilli: m.monthMilli,
      })),
    };
    pusherOf().push(null, snap);
  };

  const remind = async (host: HostServices): Promise<void> => {
    const cfg = await configOf(host);
    const zone = await zoneOf(host, cfg);
    const nowMs = host.now().getTime();
    const p = localParts(nowMs, zone);
    const key = `${p.year}-${String(p.month).padStart(2, '0')}`;
    if (reminded === key || p.day < cfg.reminderDay || p.hour < REMIND_HOUR) return;
    const start = monthStart(p.year, p.month, zone);
    const unread = allMeters(host).filter((m) => {
      const last = readingsOf(host, m.id, nowMs).at(-1);
      return !last || Date.parse(last.at) < start;
    });
    if (unread.length === 0) return;
    host.notify({
      level: 'info',
      title: 'Time to read the meters',
      titleKey: 'm.meters.notify.title',
      body: `Not read yet this month: ${unread.map((m) => m.name).join(', ')}`,
      bodyKey: 'm.meters.notify.body',
      vars: { names: unread.map((m) => m.name).join(', ') },
      dedupeKey: `meters:reminder:${key}`,
    });
    reminded = key;
    await host.store.set(REMINDED_KEY, key);
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_meters_meters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        unit TEXT NOT NULL,
        price_e4 INTEGER,
        base_fee_cents INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE m_meters_readings (
        id TEXT PRIMARY KEY,
        meter_id TEXT NOT NULL,
        at TEXT NOT NULL,
        value_milli INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        replaced INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX m_meters_readings_meter ON m_meters_readings (meter_id, at);`,
      },
    ],
    async setup(host) {
      pusher = createSnapshotPusher(host);
      reminded = (await host.store.get<string>(REMINDED_KEY)) ?? null;
    },
    jobs: {
      // Hourly: month estimates move with time; sends the monthly reminder once per month.
      refresh: async ({ host }) => {
        await remind(host);
        await pushSnapshot(host);
      },
    },
    onInstanceChange: async (kind, _instance, host) => {
      if (kind !== 'removed') await pushSnapshot(host);
    },
    routes(r, host) {
      const db = host.store.db;

      r.get('/overview', { level: 'view' }, (): Promise<Overview> => buildOverview(host));

      r.post('/meters', { level: 'edit', body: NewMeter }, async (req) => {
        const b = req.body;
        const count = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_meters_meters')?.n ?? 0;
        if (count >= MAX_METERS) throw new DashError('invalid', `At most ${MAX_METERS} meters`, { reason: 'limit' });
        const id = newId(host.now());
        db.run(
          'INSERT INTO m_meters_meters (id, name, kind, unit, price_e4, base_fee_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [
            id,
            b.name,
            b.kind,
            b.unit,
            b.price == null ? null : parseScaled(b.price, 4),
            b.baseFee === undefined ? 0 : parseScaled(b.baseFee, 2),
            host.now().toISOString(),
          ],
        );
        await pushSnapshot(host);
        return { id };
      });

      r.patch('/meters/:id', { level: 'edit', body: PatchMeter }, async (req) => {
        const m = meterOrThrow(host, req.params['id']);
        const b = req.body;
        db.run('UPDATE m_meters_meters SET name = ?, kind = ?, unit = ?, price_e4 = ?, base_fee_cents = ? WHERE id = ?', [
          b.name ?? m.name,
          b.kind ?? m.kind,
          b.unit ?? m.unit,
          b.price === undefined ? m.price_e4 : b.price === null ? null : parseScaled(b.price, 4),
          b.baseFee === undefined ? m.base_fee_cents : parseScaled(b.baseFee, 2),
          m.id,
        ]);
        await pushSnapshot(host);
        return { id: m.id };
      });

      r.delete('/meters/:id', { level: 'edit' }, async (req) => {
        const m = meterOrThrow(host, req.params['id']);
        db.transaction(() => {
          db.run('DELETE FROM m_meters_readings WHERE meter_id = ?', [m.id]);
          db.run('DELETE FROM m_meters_meters WHERE id = ?', [m.id]);
        });
        await pushSnapshot(host);
        return undefined;
      });

      r.post('/meters/:id/readings', { level: 'edit', body: NewReading }, async (req) => {
        const m = meterOrThrow(host, req.params['id']);
        const b = req.body;
        const now = host.now();
        const at = new Date(b.at ?? now.toISOString()).toISOString();
        const milli = parseScaled(b.value, 3) ?? 0;
        if (Date.parse(at) > now.getTime() + 3_600_000) throw new DashError('invalid', 'A reading cannot be in the future', { reason: 'future' });
        const id = newId(now);
        db.transaction(() => {
          const n = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_meters_readings WHERE meter_id = ?', [m.id])?.n ?? 0;
          if (n >= MAX_READINGS) throw new DashError('invalid', `At most ${MAX_READINGS} readings per meter`, { reason: 'limit' });
          const prev = db.get<ReadingRow>(
            'SELECT * FROM m_meters_readings WHERE meter_id = ? AND at <= ? ORDER BY at DESC, created_at DESC, id DESC LIMIT 1',
            [m.id, at],
          );
          const next = db.get<ReadingRow>(
            'SELECT * FROM m_meters_readings WHERE meter_id = ? AND at > ? ORDER BY at, created_at, id LIMIT 1',
            [m.id, at],
          );
          if (!b.replaced && prev && milli < prev.value_milli) {
            throw new DashError(
              'invalid',
              `The reading is lower than the previous one (${formatScaled(prev.value_milli, 3)} ${m.unit}). Mark the meter as replaced if it was swapped.`,
              { reason: 'lower', previous: formatScaled(prev.value_milli, 3) },
            );
          }
          if (next && next.replaced === 0 && milli > next.value_milli) {
            throw new DashError(
              'invalid',
              `The reading is higher than the next one (${formatScaled(next.value_milli, 3)} ${m.unit}).`,
              { reason: 'higher', next: formatScaled(next.value_milli, 3) },
            );
          }
          db.run(
            'INSERT INTO m_meters_readings (id, meter_id, at, value_milli, user_id, user_name, replaced, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [id, m.id, at, milli, req.user.id, req.user.name, b.replaced ? 1 : 0, now.toISOString()],
          );
        });
        await pushSnapshot(host);
        return { id };
      });

      r.delete('/meters/:id/readings/:rid', { level: 'edit' }, async (req) => {
        const m = meterOrThrow(host, req.params['id']);
        const rows = readingsOf(host, m.id);
        const idx = rows.findIndex((x) => x.id === req.params['rid']);
        const row = rows[idx];
        if (!row) throw new DashError('not_found', 'Not found');
        const prev = rows[idx - 1];
        const next = rows[idx + 1];
        if (row.replaced === 1 && prev && next && next.replaced === 0 && next.value_milli < prev.value_milli) {
          throw new DashError('conflict', 'Deleting this replacement would leave a falling reading', { reason: 'replacement' });
        }
        db.run('DELETE FROM m_meters_readings WHERE id = ?', [row.id]);
        await pushSnapshot(host);
        return undefined;
      });
    },
  });
}

export default createServer();
