import { describe, expect, it } from 'vitest';
import { setup, T0 } from './helpers.js';
import { compact, history, insertSamples } from '../server/samples.js';

const DAY = 86_400_000;
const count = (host: Awaited<ReturnType<typeof setup>>['host'], tier: number) =>
  host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_network_samples WHERE tier = ?', [tier])?.n;

describe('samples', () => {
  it('samples compacted to 1-min after 24 h and 1-h after 30 d', async () => {
    const { host } = await setup();
    const now = T0.getTime();
    const db = host.store.db;
    // 10 raw samples every 10 s within one minute, 2 days ago
    const base = Math.floor((now - 2 * DAY) / 60_000) * 60_000;
    insertSamples(db, Array.from({ length: 6 }, (_, i) => ({ series: 'latency' as const, t: base + i * 10_000, v: i * 10 })));
    insertSamples(db, [{ series: 'latency', t: now - 1000, v: 5 }]);
    compact(db, now);
    expect(count(host, 0)).toBe(1); // the fresh one stays raw
    expect(db.get<{ t: number; v: number }>('SELECT t, v FROM m_network_samples WHERE tier = 1')).toEqual({ t: base, v: 25 });

    // the minute row is 40 d old: rolls into an hour row
    compact(db, now + 38 * DAY);
    expect(count(host, 1)).toBe(0);
    const hour = db.get<{ t: number; v: number }>('SELECT t, v FROM m_network_samples WHERE tier = 2');
    expect(hour?.v).toBe(25);
    expect(hour?.t).toBe(Math.floor(base / 3_600_000) * 3_600_000);

    compact(db, now + 400 * DAY);
    expect(count(host, 2)).toBe(0);
  });

  it('history returns ≤ 600 points', async () => {
    const { host } = await setup();
    const now = T0.getTime();
    const db = host.store.db;
    insertSamples(db, Array.from({ length: 8640 }, (_, i) => ({ series: 'latency' as const, t: now - DAY + i * 10_000, v: i % 50 })));
    const day = history(db, 'latency', now - DAY, now);
    expect(day.length).toBeLessThanOrEqual(600);
    expect(day.length).toBeGreaterThan(500);
    expect(history(db, 'latency', now - 100_000, now).length).toBe(10);
    expect(history(db, 'latency', now, now - 1)).toEqual([]);
  });

  it('history route validates and answers', async () => {
    const { host, router } = await setup();
    insertSamples(host.store.db, [{ series: 'rx', t: 1000, v: 3.14159 }]);
    const ok = await router.call('GET', '/history', { level: 'view', query: { series: 'rx', from: '900', to: '1100' } });
    expect(ok.body).toEqual({ series: 'rx', from: 900, to: 1100, points: [[1000, 3.14]] });
    expect((await router.call('GET', '/history', { level: 'view', query: { series: 'bogus', from: '0', to: '1' } })).status).toBe(422);
  });

  it('compaction job runs and keeps everything recent', async () => {
    const { host, job } = await setup();
    insertSamples(host.store.db, [{ series: 'loss', t: T0.getTime() - 1000, v: 0 }]);
    await job('compact');
    expect(count(host, 0)).toBe(1);
  });
});
