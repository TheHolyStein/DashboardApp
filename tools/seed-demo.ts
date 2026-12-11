// Seeds a data directory with demo data for performance baselines and demos:
// 2 users, every module enabled and placed on a page, 500 calendar events, 300 todos and 30 days of samples.
//
//   pnpm seed:demo <dataDir> [--now 2026-12-11T08:00:00Z] [--seed 1] [--force]
//
// Uses the server's own code (openDb, migrateCore, migrateModule, createUser) and the modules' own repositories
// (calendar upsertEvent, todo createItem), so the data is what the app itself would have written. It never starts the
// server, so no job runs and nothing touches the network. Tools are not covered by the eslint boundary elements, so
// importing apps/* and modules/* here is allowed; nothing may import this file.
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ModuleServer } from '../packages/contract/src/index.ts';
import { createUser, type UserDeps } from '../apps/server/src/auth/users.ts';
import { updatePrefs } from '../apps/server/src/auth/users.ts';
import { openDb } from '../apps/server/src/core/db.ts';
import { migrateCore, migrateModule } from '../apps/server/src/core/migrate.ts';
import { createModuleDb } from '../apps/server/src/core/modules/module-db.ts';
import { ensureStarterPage } from '../apps/server/src/core/pages.ts';
import { uuidv7 } from '../apps/server/src/core/ids.ts';
import { createCalendar, ensurePersonal, share } from '../modules/calendar/server/calendars.ts';
import { upsertEvent } from '../modules/calendar/server/events-repo.ts';
import { toVEvent, type EventInput } from '../modules/calendar/server/ical.ts';
import { createItem } from '../modules/todo/server/items.ts';
import { insertItem } from '../modules/basket/server/items.ts';
import { addEntry } from '../modules/recipes/server/plan.ts';
import { createRecipe } from '../modules/recipes/server/recipes.ts';
import { createTag } from '../modules/recipes/server/tags.ts';

type Db = ReturnType<typeof openDb>;
const ROOT = resolve(import.meta.dirname, '..');
export const DEFAULT_NOW = '2026-12-11T08:00:00.000Z';
export const DEFAULT_SEED = 20261111;
export const DEMO_PASSWORD = 'demo-password-1234';
export const COUNTS = { events: 500, todos: 300, days: 30 } as const;
const TZ = 'Europe/Berlin';
const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

export interface SeedOptions {
  dataDir: string;
  /** The "current time" of the seeded data (ISO). Default `DEFAULT_NOW`. */
  now?: string;
  seed?: number;
  /** Seed even when the directory looks like a production data dir (its database is deleted first). */
  force?: boolean;
}

export interface SeedSummary {
  users: string[];
  modules: string[];
  events: number;
  todos: number;
  sampleRows: number;
  instances: number;
  dbBytes: number;
}

/** Deterministic PRNG (mulberry32). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A directory that holds a dashboard database or secret key, or is the standard deploy location. */
export function looksLikeProd(dir: string): boolean {
  const abs = resolve(dir);
  if (abs === '/var/lib/dashboard' || abs === '/etc/dashboard') return true;
  return ['dashboard.sqlite', 'dashboard.sqlite-wal', 'secret.key'].some((f) => existsSync(join(abs, f)));
}

function pickFrom<T>(rnd: () => number, list: readonly T[]): T {
  return list[Math.floor(rnd() * list.length)] as T;
}
const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const wall = (ms: number): string => `${ymd(ms)}T${new Date(ms).toISOString().slice(11, 19)}`;
const RRULES = ['FREQ=DAILY;COUNT=20', 'FREQ=WEEKLY;COUNT=26', 'FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=30', 'FREQ=MONTHLY;COUNT=12'];
const TITLES = [
  'Team sync', 'Dentist', 'Piano lesson', 'Groceries', 'School pickup', 'Yoga', 'Dinner with friends', 'Car service',
  'Parents evening', 'Football training', 'Haircut', 'Plumber visit', 'Book club', 'Swimming', 'Video call', 'Market day',
];
const TODO_TITLES = [
  'Buy milk', 'Call the plumber', 'Pay electricity bill', 'Water the plants', 'Take out the bins', 'Book dentist',
  'Return library books', 'Clean the bathroom', 'Fix bike tyre', 'Order birthday present', 'Renew car insurance',
  'Vacuum living room', 'Back up photos', 'Buy bread', 'Wash the car', 'Sort the garage',
];

/** Module ids that ship in modules/, each with its server definition and manifest. */
async function loadServers(): Promise<ModuleServer[]> {
  const ids = readdirSync(join(ROOT, 'modules'), { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('_') && existsSync(join(ROOT, 'modules', e.name, 'server', 'index.ts')))
    .map((e) => e.name)
    .sort();
  const out: ModuleServer[] = [];
  for (const id of ids) {
    const mod = (await import(join(ROOT, 'modules', id, 'server', 'index.ts'))) as { default: ModuleServer };
    out.push(mod.default);
  }
  return out;
}

function seedCalendar(db: Db, adminId: string, memberId: string, now: Date, rnd: () => number): number {
  const mdb = createModuleDb(db, 'calendar');
  ensurePersonal(mdb, adminId, now);
  ensurePersonal(mdb, memberId, now);
  const personal = (u: string): string => (db.prepare('SELECT calendar_id FROM m_calendar_personal WHERE user_id = ?').get(u) as { calendar_id: string }).calendar_id;
  const household = createCalendar(mdb, adminId, { name: 'Household', color: '#16a34a' }, { now });
  share(mdb, household.id, adminId, memberId, 'edit');
  const targets: Array<[string, string]> = [[personal(adminId), adminId], [personal(memberId), memberId], [household.id, adminId], [household.id, adminId]];
  const midnight = Math.floor(now.getTime() / DAY) * DAY;
  for (let i = 0; i < COUNTS.events; i++) {
    const [calendarId, creator] = pickFrom(rnd, targets);
    const dayOffset = Math.floor(rnd() * 150) - 50;
    const uid = `demo-${String(i).padStart(4, '0')}@dashboard.local`;
    const title = `${pickFrom(rnd, TITLES)} ${i % 7 === 0 ? '#chores' : ''}`.trim();
    let input: EventInput;
    if (i % 10 === 0) {
      const start = midnight + dayOffset * DAY;
      input = { title, start: ymd(start), end: ymd(start + DAY), allDay: true, timeZone: 'floating' };
    } else {
      const start = midnight + dayOffset * DAY + (7 + Math.floor(rnd() * 13)) * HOUR + Math.floor(rnd() * 4) * 15 * MIN;
      const end = start + (30 + Math.floor(rnd() * 5) * 30) * MIN;
      input = {
        title, start: wall(start), end: wall(end), allDay: false, timeZone: TZ,
        location: rnd() < 0.3 ? 'Home' : '', description: rnd() < 0.2 ? 'Bring the documents.' : '',
        rrule: i % 5 === 1 ? pickFrom(rnd, RRULES) : null,
      };
    }
    upsertEvent(mdb, calendarId, toVEvent(input, uid, now), { creatorId: creator, now });
  }
  return (db.prepare("SELECT COUNT(*) AS n FROM m_calendar_events WHERE recurrence_id = ''").get() as { n: number }).n;
}

function seedTodos(db: Db, adminId: string, memberId: string, now: Date, rnd: () => number): number {
  const mdb = createModuleDb(db, 'todo');
  const lists = ['day', 'week', 'month', 'deadline', 'chores'] as const;
  for (let i = 0; i < COUNTS.todos; i++) {
    const list = pickFrom(rnd, lists);
    const owner = rnd() < 0.6 ? adminId : memberId;
    const due = list === 'deadline' || (list === 'chores' && i % 3 === 0) ? ymd(now.getTime() + (Math.floor(rnd() * 60) - 10) * DAY) : null;
    const item = createItem(
      mdb,
      {
        list, title: `${pickFrom(rnd, TODO_TITLES)} ${i}`, ownerId: owner, due,
        visibility: rnd() < 0.7 ? 'shared' : 'private',
        ...(list === 'chores' && i % 3 === 0 ? { repeatEvery: 1 + (i % 4), repeatUnit: 'week' as const, rotation: [adminId, memberId] } : {}),
      },
      new Date(now.getTime() - Math.floor(rnd() * 20) * DAY),
      TZ,
    );
    if (rnd() < 0.25) db.prepare('UPDATE m_todo_items SET done = 1, done_at = ?, done_by = ? WHERE id = ?').run(now.toISOString(), owner, item.id);
  }
  return (db.prepare('SELECT COUNT(*) AS n FROM m_todo_items').get() as { n: number }).n;
}

const MONDAY = 1;
/** Local date (YYYY-MM-DD) of the Monday after `now`, plus `offset` days. */
function nextMonday(now: Date, offset = 0): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + ((MONDAY - d.getUTCDay() + 7) % 7 || 7) + offset);
  return ymd(d.getTime());
}

/** Recipes with two tags, three planned meals next week and two loose basket items. Fixed content: no PRNG use. */
function seedKitchen(db: Db, adminId: string, memberId: string, now: Date): void {
  const recipes = createModuleDb(db, 'recipes');
  const easy = createTag(recipes, { name: 'easy', colour: null }, now);
  const protein = createTag(recipes, { name: 'protein rich', colour: null }, now);
  const line = (raw: string, qty: number, unit: 'g' | 'ml' | 'piece' | null, name: string, category: 'produce' | 'dairy' | 'pantry' | 'meat') =>
    ({ raw, qty, unit, name, category });
  const pasta = createRecipe(recipes, {
    title: 'Tomato pasta', description: 'Quick weeknight pasta.', servings: 4, prepMin: 10, cookMin: 15,
    ingredients: [line('400 g pasta', 400, 'g', 'pasta', 'pantry'), line('500 g tomatoes', 500, 'g', 'tomatoes', 'produce'), line('1 onion', 1, 'piece', 'onion', 'produce')],
    steps: [{ text: 'Cook the pasta.' }, { text: 'Simmer chopped tomatoes and onion, combine.' }], tagIds: [easy.id],
  }, adminId, now);
  const bowl = createRecipe(recipes, {
    title: 'Chicken rice bowl', description: null, servings: 2, prepMin: 15, cookMin: 20,
    ingredients: [line('300 g chicken breast', 300, 'g', 'chicken breast', 'meat'), line('200 g rice', 200, 'g', 'rice', 'pantry'), line('200 g yoghurt', 200, 'g', 'yoghurt', 'dairy')],
    steps: [{ text: 'Cook rice and chicken, serve with yoghurt.' }], tagIds: [easy.id, protein.id],
  }, memberId, now);
  addEntry(recipes, { recipeId: pasta.id, date: nextMonday(now), slot: 'dinner', servings: 4 }, adminId, now);
  addEntry(recipes, { recipeId: bowl.id, date: nextMonday(now, 1), slot: 'dinner', servings: 2 }, memberId, now);
  addEntry(recipes, { recipeId: pasta.id, date: nextMonday(now, 3), slot: 'lunch', servings: 2 }, memberId, now);
  const basket = createModuleDb(db, 'basket');
  insertItem(basket, { id: uuidv7(now), name: 'Milk', qty: 2, unit: 'l', note: null, sourceKey: null, createdBy: adminId }, now);
  insertItem(basket, { id: uuidv7(now), name: 'Coffee', qty: null, unit: null, note: null, sourceKey: null, createdBy: memberId }, now);
}

interface SeriesSpec {
  series: string;
  base: number;
  amp: number;
  noise: number;
  /** Clamp to >= 0 (and <= max when given). */
  max?: number;
}

/** 30 days: one-minute rows for everything older than 24 h and raw (here also one per minute) rows for the last day. */
function writeSamples(
  db: Db,
  table: string,
  tierCol: string,
  tiers: { raw: number; minute: number },
  specs: SeriesSpec[],
  now: Date,
  rnd: () => number,
): number {
  const stmt = db.prepare(`INSERT OR REPLACE INTO ${table} (series, ${tierCol}, t, v) VALUES (?, ?, ?, ?)`);
  const end = Math.floor(now.getTime() / MIN) * MIN;
  const start = end - COUNTS.days * DAY;
  let rows = 0;
  db.transaction(() => {
    for (const s of specs) {
      for (let t = start; t <= end; t += MIN) {
        const phase = ((t % DAY) / DAY) * 2 * Math.PI;
        let v = s.base + s.amp * Math.sin(phase) + (rnd() - 0.5) * 2 * s.noise;
        v = Math.max(0, s.max === undefined ? v : Math.min(s.max, v));
        stmt.run(s.series, t > end - DAY ? tiers.raw : tiers.minute, t, Math.round(v * 100) / 100);
        rows++;
      }
    }
  })();
  return rows;
}

function seedSamples(db: Db, now: Date, rnd: () => number): number {
  let rows = 0;
  rows += writeSamples(db, 'm_network_samples', 'tier', { raw: 0, minute: 1 }, [
    { series: 'latency', base: 18, amp: 4, noise: 3 },
    { series: 'loss', base: 0.2, amp: 0.1, noise: 0.2, max: 100 },
    { series: 'dns', base: 22, amp: 5, noise: 4 },
    { series: 'rx', base: 400_000, amp: 300_000, noise: 100_000 },
    { series: 'tx', base: 80_000, amp: 50_000, noise: 30_000 },
    { series: 'gateway', base: 1.5, amp: 0.3, noise: 0.5 },
    { series: 'speed_down', base: 280, amp: 20, noise: 15 },
  ], now, rnd);
  rows += writeSamples(db, 'm_server_health_samples', 'res', { raw: 0, minute: 1 }, [
    { series: 'cpu', base: 6, amp: 3, noise: 4, max: 100 },
    { series: 'mem', base: 38, amp: 2, noise: 1, max: 100 },
    { series: 'temp', base: 46, amp: 4, noise: 1.5 },
    { series: 'disk', base: 41, amp: 0.2, noise: 0.1, max: 100 },
  ], now, rnd);
  rows += writeSamples(db, 'm_pings_samples', 'res', { raw: 0, minute: 60 }, ['ms:router', 'ms:nas', 'ms:blog'].map((series, i) => (
    { series, base: 12 + i * 30, amp: 3, noise: 5 }
  )).concat(['up:router', 'up:nas', 'up:blog'].map((series) => ({ series, base: 1, amp: 0, noise: 0, max: 1 }))), now, rnd);
  rows += writeSamples(db, 'm_nas_samples', 'res', { raw: 0, minute: 60 }, [
    { series: 'used:volume1', base: 3.1e12, amp: 1e9, noise: 5e8 },
    { series: 'temp:system', base: 41, amp: 2, noise: 1 },
    { series: 'temp:disk1', base: 36, amp: 2, noise: 1 },
    { series: 'temp:disk2', base: 37, amp: 2, noise: 1 },
  ], now, rnd);
  return rows;
}

export async function seedDemo(opts: SeedOptions): Promise<SeedSummary> {
  const dataDir = resolve(opts.dataDir);
  const now = new Date(opts.now ?? DEFAULT_NOW);
  if (Number.isNaN(now.getTime())) throw new Error(`invalid --now: ${opts.now}`);
  if (existsSync(dataDir) && readdirSync(dataDir).length > 0 && looksLikeProd(dataDir)) {
    if (!opts.force) {
      throw new Error(`${dataDir} looks like a real data directory (database or secret key present); pass --force to replace its database`);
    }
    for (const f of ['dashboard.sqlite', 'dashboard.sqlite-wal', 'dashboard.sqlite-shm']) rmSync(join(dataDir, f), { force: true });
  }
  mkdirSync(dataDir, { recursive: true });
  const rnd = prng(opts.seed ?? DEFAULT_SEED);
  const servers = await loadServers();
  const db = openDb(join(dataDir, 'dashboard.sqlite'));
  try {
    migrateCore(db);
    for (const s of servers) {
      migrateModule(db, s.manifest.id, s.migrations ?? []);
      db.prepare('INSERT OR IGNORE INTO module_state (module_id) VALUES (?)').run(s.manifest.id); // enabled by default, as the loader does
    }

    const deps: UserDeps = { db, audit: () => undefined, now: () => now, onUserCreated: (id) => void ensureStarterPage(db, id, () => now) };
    const admin = await createUser(deps, { name: 'Demo Admin', password: DEMO_PASSWORD, role: 'admin' });
    const member = await createUser(deps, { name: 'Demo Member', password: DEMO_PASSWORD, role: 'member' });
    for (const u of [admin, member]) updatePrefs(db, u.id, { timeZone: TZ });

    // The pings module needs targets to have series; its admin config is validated by its own schema.
    const pings = servers.find((s) => s.manifest.id === 'pings');
    if (pings) {
      const config = pings.manifest.config.parse({
        targets: [
          { id: 'router', name: 'Router', url: 'http://192.168.1.1/', kind: 'lan' },
          { id: 'nas', name: 'NAS', url: 'http://192.168.1.20:5000/', kind: 'lan' },
          { id: 'blog', name: 'Blog', url: 'https://example.org/', kind: 'public' },
        ],
      });
      db.prepare('UPDATE module_state SET config = ? WHERE module_id = ?').run(JSON.stringify(config), 'pings');
    }

    const events = seedCalendar(db, admin.id, member.id, now, rnd);
    const todos = seedTodos(db, admin.id, member.id, now, rnd);
    seedKitchen(db, admin.id, member.id, now);
    const sampleRows = seedSamples(db, now, rnd);

    // Tiles: every module on the admin's starter page; user-scoped modules also on the member's.
    const insert = db.prepare('INSERT INTO instances (id, module_id, page_id, settings, x, y, w, h, mobile_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    let instances = 0;
    for (const [owner, only] of [[admin.id, null], [member.id, 'user']] as const) {
      const pageId = (db.prepare('SELECT id FROM pages WHERE owner_id = ? ORDER BY sort LIMIT 1').get(owner) as { id: string }).id;
      let x = 0, y = 0, rowH = 0, order = 0;
      for (const s of servers) {
        const m = s.manifest;
        if (only !== null && m.scope !== only) continue;
        const parsed = m.settings.safeParse({});
        if (!parsed.success) continue;
        const { w, h } = m.tile.default;
        if (x + w > 12) { x = 0; y += rowH; rowH = 0; }
        insert.run(uuidv7(now), m.id, pageId, JSON.stringify(parsed.data), x, y, w, h, order++);
        instances++;
        x += w;
        rowH = Math.max(rowH, h);
      }
    }
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.exec('VACUUM');
    const dbBytes = (db.prepare('PRAGMA page_count').pluck().get() as number) * (db.prepare('PRAGMA page_size').pluck().get() as number);
    return { users: [admin.name, member.name], modules: servers.map((s) => s.manifest.id), events, todos, sampleRows, instances, dbBytes };
  } finally {
    db.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const dir = args.find((a, i) => !a.startsWith('--') && !['--now', '--seed'].includes(args[i - 1] ?? ''));
  if (!dir) {
    console.error('usage: pnpm seed:demo <dataDir> [--now <iso>] [--seed <n>] [--force]');
    process.exit(2);
  }
  const opts: SeedOptions = { dataDir: dir, force: args.includes('--force') };
  const nowArg = flag('--now');
  if (nowArg) opts.now = nowArg;
  const seedArg = flag('--seed');
  if (seedArg) opts.seed = Number(seedArg);
  seedDemo(opts).then(
    (s) => {
      console.log(`seeded ${dir}: ${s.users.join(', ')} (password "${DEMO_PASSWORD}"), ${s.modules.length} modules, ${s.events} events, ${s.todos} todos, ${s.sampleRows} sample rows, ${s.instances} tiles, db ${(s.dbBytes / 1e6).toFixed(1)} MB`);
    },
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
