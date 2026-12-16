import { z } from 'zod';
import { DashError } from '@dash/contract';
import type { HostServices, QueryArgs, QueryCtx, QueryResult } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { type Config, type HistoryEntry, type Snapshot, type WirePlant } from '../manifest.js';
import { dayOf, diffDays, dueDay, hourOf, localMidnightUtc, validDate } from './days.js';

const NOTIFIED_KEY = 'notified';
const NOTIFY_HOUR = 8;

const Interval = z.number().int().min(0).max(3650);
const Day = z.string().refine(validDate, 'Not a real date');
const MAX_PLANTS = 200;
const KEEP_EVENTS = 100;
const DEDUPE_MS = 60_000;
const NewPlant = z.object({
  name: z.string().trim().min(1).max(80),
  location: z.string().trim().max(80).default(''),
  waterEvery: Interval.min(1).default(7),
  fertEvery: Interval.default(0),
  notes: z.string().trim().max(1000).default(''),
  /** Optional local day the plant was last watered (counts as a history entry without a person). */
  lastWatered: Day.optional(),
});
const PatchPlant = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  location: z.string().trim().max(80).optional(),
  waterEvery: Interval.min(1).optional(),
  fertEvery: Interval.optional(),
  notes: z.string().trim().max(1000).optional(),
});

interface PlantRow {
  id: string;
  name: string;
  location: string;
  water_every: number;
  fert_every: number;
  notes: string;
  created_at: string;
}
interface EventRow {
  id: string;
  plant_id: string;
  kind: 'water' | 'fertilize';
  at: string;
  user_name: string | null;
}

const COLS = 'id, name, location, water_every, fert_every, notes, created_at';

const validZone = (zone: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** Household zone: admin config `timeZone` when valid; blank or invalid = the first admin user's zone (when valid), else UTC. */
export async function householdZone(host: HostServices): Promise<string> {
  const configured = (await host.config<Config>()).timeZone?.trim();
  if (configured && validZone(configured)) return configured;
  const users = await host.users();
  const adminZone = users.find((u) => u.role === 'admin')?.timeZone;
  return adminZone && validZone(adminZone) ? adminZone : 'UTC';
}

function lastEvents(host: HostServices): Map<string, { water?: EventRow; fertilize?: EventRow }> {
  const rows = host.store.db.all<EventRow>(
    `SELECT e.id, e.plant_id, e.kind, e.at, e.user_name FROM m_plants_events e WHERE e.id = (
       SELECT id FROM m_plants_events WHERE plant_id = e.plant_id AND kind = e.kind ORDER BY at DESC, id DESC LIMIT 1)`,
  );
  const out = new Map<string, { water?: EventRow; fertilize?: EventRow }>();
  for (const e of rows) {
    const cur = out.get(e.plant_id) ?? {};
    cur[e.kind] = e;
    out.set(e.plant_id, cur);
  }
  return out;
}

export function buildPlants(host: HostServices, zone: string): { today: string; plants: WirePlant[]; dues: Map<string, string> } {
  const today = dayOf(host.now(), zone);
  const events = lastEvents(host);
  const dues = new Map<string, string>();
  const plants = host.store.db.all<PlantRow>(`SELECT ${COLS} FROM m_plants_plants`).map((p): WirePlant => {
    const ev = events.get(p.id) ?? {};
    const baseline = dayOf(new Date(p.created_at), zone);
    const water = dueDay(baseline, ev.water?.at ?? null, p.water_every, zone);
    const fert = dueDay(baseline, ev.fertilize?.at ?? null, p.fert_every, zone);
    if (water) dues.set(p.id, water);
    return {
      id: p.id,
      name: p.name,
      location: p.location,
      waterEvery: p.water_every,
      fertEvery: p.fert_every,
      notes: p.notes,
      waterDays: water ? diffDays(water, today) : 0,
      fertDays: fert ? diffDays(fert, today) : null,
      lastWatered: ev.water?.at ?? null,
      lastWateredBy: ev.water?.user_name ?? null,
      lastFertilized: ev.fertilize?.at ?? null,
      lastFertilizedBy: ev.fertilize?.user_name ?? null,
    };
  });
  plants.sort((a, b) => a.waterDays - b.waterDays || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { today, plants, dues };
}

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  async function snapshot(host: HostServices): Promise<Snapshot> {
    const { today, plants } = buildPlants(host, await householdZone(host));
    return { today, plants };
  }
  async function publish(host: HostServices): Promise<Snapshot> {
    const snap = await snapshot(host);
    pusherOf().push(null, snap);
    host.bus.publish('query.changed', { name: 'dated.items', source: 'plants' });
    return snap;
  }

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_plants_plants (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          location TEXT NOT NULL,
          water_every INTEGER NOT NULL,
          fert_every INTEGER NOT NULL,
          notes TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE m_plants_events (
          id TEXT PRIMARY KEY,
          plant_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          at TEXT NOT NULL,
          user_id TEXT,
          user_name TEXT
        );
        CREATE INDEX m_plants_events_plant ON m_plants_events (plant_id, at);`,
      },
    ],
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    jobs: {
      // Re-pushes (the day may have rolled over) and sends the daily "needs water" reminder once per local day, from 08:00.
      refresh: async ({ host }) => {
        const zone = await householdZone(host);
        const { today, plants } = buildPlants(host, zone);
        pusherOf().push(null, { today, plants });
        if (hourOf(host.now(), zone) < NOTIFY_HOUR) return;
        if ((await host.store.get<string>(NOTIFIED_KEY)) === today) return;
        const thirsty = plants.filter((p) => p.waterDays <= 0);
        if (thirsty.length === 0) return;
        await host.store.set(NOTIFIED_KEY, today);
        const names = thirsty.slice(0, 6).map((p) => p.name).join(', ') + (thirsty.length > 6 ? ', ...' : '');
        host.notify({
          level: 'info',
          title: `${thirsty.length} plant(s) need water`,
          body: names,
          titleKey: 'm.plants.notify.title',
          bodyKey: 'm.plants.notify.body',
          vars: { count: thirsty.length, names },
          dedupeKey: `plants:water:${today}`,
        });
      },
    },
    answer: {
      // Next watering day of every plant with a schedule inside [from, to). Overdue plants show on today when today is in range.
      'dated.items': async (ctx: QueryCtx, args: QueryArgs<'dated.items'>, host): Promise<Array<QueryResult<'dated.items'>>> => {
        const zone = await householdZone(host);
        const { today, dues, plants } = buildPlants(host, zone);
        const userZone = (await host.users()).find((u) => u.id === ctx.userId)?.timeZone ?? 'UTC';
        const from = Date.parse(args.from);
        const to = Date.parse(args.to);
        const out: Array<QueryResult<'dated.items'>> = [];
        for (const p of plants) {
          const due = dues.get(p.id);
          if (!due) continue;
          const day = due < today ? today : due;
          const at = localMidnightUtc(day, userZone);
          if (at < from || at >= to) continue;
          out.push({
            id: `plants:water:${p.id}`,
            kind: 'plant',
            title: p.name,
            start: new Date(at).toISOString(),
            end: null,
            allDay: true,
            icon: 'note',
            color: null,
            done: null,
            createdBy: null,
            creatorLabel: p.location || null,
            href: '?p=dashboard',
            toggleUrl: null,
          });
        }
        return out.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
      },
    },
    onInstanceChange(kind, instance) {
      if (kind === 'removed') pusherOf().forget(instance.id);
      return Promise.resolve();
    },
    routes(r, host) {
      const exists = (id: string): PlantRow => {
        const row = host.store.db.get<PlantRow>(`SELECT ${COLS} FROM m_plants_plants WHERE id = ?`, [id]);
        if (!row) throw new DashError('not_found', 'Not found');
        return row;
      };
      const record = (id: string, kind: 'water' | 'fertilize', user: { id: string; name: string }, at: Date = host.now()): boolean => {
        const last = host.store.db.get<{ at: string }>(
          'SELECT at FROM m_plants_events WHERE plant_id = ? AND kind = ? ORDER BY at DESC, id DESC LIMIT 1', [id, kind],
        );
        if (last && Math.abs(at.getTime() - Date.parse(last.at)) < DEDUPE_MS) return false;
        host.store.db.run('INSERT INTO m_plants_events (id, plant_id, kind, at, user_id, user_name) VALUES (?, ?, ?, ?, ?, ?)', [
          newId(host.now()), id, kind, at.toISOString(), user.id, user.name,
        ]);
        // Keep the newest KEEP_EVENTS per plant (and always the latest of each kind).
        host.store.db.run(
          `DELETE FROM m_plants_events WHERE plant_id = ?
             AND id NOT IN (SELECT id FROM m_plants_events WHERE plant_id = ? ORDER BY at DESC, id DESC LIMIT ${KEEP_EVENTS})
             AND id NOT IN (SELECT e.id FROM m_plants_events e WHERE e.plant_id = ? AND e.id = (
               SELECT id FROM m_plants_events WHERE plant_id = ? AND kind = e.kind ORDER BY at DESC, id DESC LIMIT 1))`,
          [id, id, id, id],
        );
        return true;
      };

      r.get('/plants', { level: 'view' }, () => snapshot(host));
      r.get('/plants/:id/history', { level: 'view' }, (req) => {
        const id = req.params['id'] ?? '';
        exists(id);
        return host.store.db
          .all<EventRow>('SELECT id, plant_id, kind, at, user_name FROM m_plants_events WHERE plant_id = ? ORDER BY at DESC, id DESC LIMIT 50', [id])
          .map((e): HistoryEntry => ({ id: e.id, kind: e.kind, at: e.at, by: e.user_name }));
      });
      r.post('/plants', { level: 'edit', body: NewPlant }, async (req) => {
        const b = req.body;
        const count = host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_plants_plants')?.n ?? 0;
        if (count >= MAX_PLANTS) throw new DashError('invalid', `At most ${MAX_PLANTS} plants`);
        const id = newId(host.now());
        host.store.db.transaction(() => {
          host.store.db.run(`INSERT INTO m_plants_plants (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
            id, b.name, b.location, b.waterEvery, b.fertEvery, b.notes, host.now().toISOString(),
          ]);
          if (b.lastWatered) {
            host.store.db.run('INSERT INTO m_plants_events (id, plant_id, kind, at, user_id, user_name) VALUES (?, ?, ?, ?, NULL, NULL)', [
              newId(host.now()), id, 'water', `${b.lastWatered}T12:00:00.000Z`,
            ]);
          }
        });
        await publish(host);
        return { id };
      });
      r.patch('/plants/:id', { level: 'edit', body: PatchPlant }, async (req) => {
        const id = req.params['id'] ?? '';
        const cur = exists(id);
        const b = req.body;
        host.store.db.run('UPDATE m_plants_plants SET name = ?, location = ?, water_every = ?, fert_every = ?, notes = ? WHERE id = ?', [
          b.name ?? cur.name, b.location ?? cur.location, b.waterEvery ?? cur.water_every, b.fertEvery ?? cur.fert_every, b.notes ?? cur.notes, id,
        ]);
        await publish(host);
        return undefined;
      });
      r.delete('/plants/:id', { level: 'edit' }, async (req) => {
        const id = req.params['id'] ?? '';
        host.store.db.transaction(() => {
          host.store.db.run('DELETE FROM m_plants_events WHERE plant_id = ?', [id]);
          host.store.db.run('DELETE FROM m_plants_plants WHERE id = ?', [id]);
        });
        await publish(host);
        return undefined;
      });
      for (const [path, kind] of [['water', 'water'], ['fertilize', 'fertilize']] as const) {
        r.post(`/plants/:id/${path}`, { level: 'edit' }, async (req) => {
          const id = req.params['id'] ?? '';
          const plant = exists(id);
          if (kind === 'fertilize' && plant.fert_every === 0) throw new DashError('invalid', 'This plant is not fertilized');
          if (record(id, kind, req.user)) await publish(host);
          return undefined;
        });
      }
      // Removes the plant's most recent event (either kind).
      r.post('/plants/:id/undo', { level: 'edit' }, async (req) => {
        const id = req.params['id'] ?? '';
        exists(id);
        host.store.db.run(
          'DELETE FROM m_plants_events WHERE id = (SELECT id FROM m_plants_events WHERE plant_id = ? ORDER BY at DESC, id DESC LIMIT 1)',
          [id],
        );
        await publish(host);
        return undefined;
      });
    },
  });
}

export default createServer();
