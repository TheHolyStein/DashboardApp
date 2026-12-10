import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openDb } from '../../src/core/db.ts';
import { migrateCore } from '../../src/core/migrate.ts';
import { createScheduler } from '../../src/core/scheduler.ts';
import { jobModule, silentLogger } from './module-env.ts';

const START = Date.parse('2026-11-12T10:00:00.000Z');
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

it('recover() spreads overdue jobs and jobs in failure backoff over at most 60 s and never moves a job later', () => {
  const db = openDb(':memory:');
  migrateCore(db);
  const iso = (sec: number): string => new Date(START + sec * 1000).toISOString();
  const ins = db.prepare(
    "INSERT INTO job_state (module_id, job, instance_id, last_run_at, failures, next_run_at) VALUES ('m', ?, '', ?, ?, ?)",
  );
  ins.run('overdue', iso(-60), 0, iso(300));
  ins.run('backoff', iso(-60), 5, iso(1800)); // failed 5 times: next try in 30 min
  ins.run('soon', iso(-60), 3, iso(610)); // backoff that ends sooner than the spread would
  ins.run('healthy', iso(-60), 0, iso(800)); // not in trouble: untouched
  const sched = createScheduler({ db, now: () => new Date(Date.now()), random: () => 0.9, instances: () => [], logger: silentLogger });
  sched.register(jobModule('m', ['overdue', 'backoff', 'soon', 'healthy'].map((name) => ({ name, intervalSec: 300 }))));
  sched.start();
  vi.setSystemTime(START + 600_000); // ten minutes of outage: "overdue" is now in the past
  sched.recover();
  const next = Object.fromEntries(sched.status().map((s) => [s.job, Math.round((Date.parse(s.nextRunAt!) - START) / 1000)]));
  // spread = random() x min(interval, 60 s) = 54 s after "now" (600 s)
  expect(next).toEqual({ overdue: 654, backoff: 654, soon: 610, healthy: 800 });
});
