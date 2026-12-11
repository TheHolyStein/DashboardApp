import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDb } from '../apps/server/src/core/db.ts';
import { afterAll, expect, test } from 'vitest';
import { seedDemo } from './seed-demo.ts';

const dirs: string[] = [];
const temp = (): string => {
  const d = mkdtempSync(path.join(tmpdir(), 'seed-demo-'));
  dirs.push(d);
  return d;
};
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

test('seeds users, modules, 500 events, 300 todos and 30 days of samples under 150 MB', async () => {
  const dir = temp();
  const s = await seedDemo({ dataDir: dir });
  expect(s.users).toHaveLength(2);
  expect(s.events).toBe(500);
  expect(s.todos).toBe(300);
  const db = openDb(path.join(dir, 'dashboard.sqlite'));
  const n = (sql: string): number => (db.prepare(sql).pluck().get() as number);
  expect(n('SELECT COUNT(*) FROM users')).toBe(2);
  expect(n("SELECT COUNT(*) FROM users WHERE role = 'admin'")).toBe(1);
  expect(n('SELECT COUNT(*) FROM module_state WHERE enabled = 0')).toBe(0);
  expect(n('SELECT COUNT(*) FROM module_state')).toBe(s.modules.length);
  expect(n("SELECT COUNT(*) FROM m_calendar_events WHERE recurrence_id = ''")).toBe(500);
  expect(n('SELECT COUNT(*) FROM m_todo_items')).toBe(300);
  expect(n('SELECT COUNT(*) FROM m_recipes_recipes')).toBe(2);
  expect(n('SELECT COUNT(*) FROM m_recipes_plan')).toBe(3);
  expect(n('SELECT COUNT(*) FROM m_basket_items')).toBe(2);
  expect(n('SELECT COUNT(*) FROM instances')).toBe(s.instances);
  for (const t of ['m_network_samples', 'm_server_health_samples', 'm_pings_samples', 'm_nas_samples']) {
    const [min, max] = Object.values(db.prepare(`SELECT MIN(t) AS a, MAX(t) AS b FROM ${t}`).get() as { a: number; b: number }) as [number, number];
    expect(max - min).toBeGreaterThanOrEqual(30 * 86_400_000);
  }
  db.close();
  expect(statSync(path.join(dir, 'dashboard.sqlite')).size).toBeLessThan(150 * 1024 * 1024);
  expect(s.dbBytes).toBeLessThan(150 * 1024 * 1024);
}, 120_000);

test('is deterministic for a fixed seed and base time', async () => {
  const sums: string[] = [];
  for (let i = 0; i < 2; i++) {
    const dir = temp();
    await seedDemo({ dataDir: dir, now: '2026-06-01T06:00:00Z', seed: 7 });
    const db = openDb(path.join(dir, 'dashboard.sqlite'));
    sums.push(
      JSON.stringify([
        db.prepare("SELECT summary, dtstart_utc FROM m_calendar_events ORDER BY uid, recurrence_id").all(),
        db.prepare('SELECT title, list, due FROM m_todo_items ORDER BY title, list, due').all(),
        db.prepare("SELECT SUM(v) FROM m_network_samples").all(),
      ]),
    );
    db.close();
  }
  expect(sums[0]).toBe(sums[1]);
}, 120_000);

test('refuses a production-looking directory unless forced', async () => {
  const dir = temp();
  writeFileSync(path.join(dir, 'dashboard.sqlite'), 'not a database');
  await expect(seedDemo({ dataDir: dir })).rejects.toThrow(/--force/);
  expect(existsSync(path.join(dir, 'dashboard.sqlite'))).toBe(true);
  await expect(seedDemo({ dataDir: dir, force: true })).resolves.toMatchObject({ events: 500 });
}, 120_000);
