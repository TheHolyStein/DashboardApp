import { cpSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { applyMigrations, createMockHost, createMockRouter, runServerContractSuite } from '@dash/module-kit/testing';
import server, { createServer } from '../server/index.js';
import type { Sources } from '../server/read.js';

const dir = import.meta.dirname + '/..';
const fixtures = `${dir}/fixtures`;
const NOW = new Date('2026-03-10T12:00:00.000Z');
const HOUR = 3_600_000;

runServerContractSuite(server, { moduleDir: dir });

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** A machine in a temp dir that tests can change: /proc and /sys copied from the fixtures, a data dir, a statfs answer. */
const stat = (user: number, idle: number): string => `cpu  ${user} 0 0 ${idle} 0 0 0 0\n`;

async function boot(opts: { noStat?: boolean } = {}) {
  const root = mkdtempSync(`${tmpdir()}/server-health-`);
  roots.push(root);
  cpSync(`${fixtures}/proc`, `${root}/proc`, { recursive: true });
  cpSync(`${fixtures}/sys`, `${root}/sys`, { recursive: true });
  if (opts.noStat) rmSync(`${root}/proc/stat`);
  else writeFileSync(`${root}/proc/stat`, stat(0, 1000));
  mkdirSync(`${root}/data`);
  const disk = { bsize: 4096, blocks: 10000, bfree: 5000, bavail: 5000 }; // 50 %
  const sources: Partial<Sources> = {
    procDir: `${root}/proc`,
    sysDir: `${root}/sys`,
    statfs: () => Promise.resolve({ ...disk }),
    rssBytes: () => 100 * 1048576,
  };
  const srv2 = createServer(sources);
  const host = createMockHost(srv2.manifest, { now: NOW, dataDir: `${root}/data` });
  applyMigrations(host, srv2.migrations ?? []);
  await srv2.setup?.(host);
  const run = (name: 'sample' | 'watch' | 'compact'): Promise<void> => {
    const fn = srv2.jobs?.[name];
    if (!fn) throw new Error(`no job ${name}`);
    return fn({ host, instance: null, signal: new AbortController().signal });
  };
  return {
    host,
    run,
    router: createMockRouter(srv2, host),
    root,
    setDiskPct: (pct: number) => {
      disk.bfree = disk.bavail = 10000 - pct * 100;
    },
    setStat: (text: string) => writeFileSync(`${root}/proc/stat`, text),
    setTemp: (c: number) => writeFileSync(`${root}/sys/class/thermal/thermal_zone0/temp`, String(c * 1000)),
    setMemPct: (pct: number) =>
      writeFileSync(`${root}/proc/meminfo`, `MemTotal: 1000 kB\nMemAvailable: ${1000 - pct * 10} kB\n`),
  };
}

describe('watch job', () => {
  it('disk 86 % notifies once', async () => {
    const m = await boot();
    m.setDiskPct(86);
    await m.run('watch');
    await m.run('watch');
    expect(m.host.notified).toHaveLength(1);
    expect(m.host.notified[0]).toMatchObject({ level: 'warn', dedupeKey: 'server-health:disk' });
  });

  it('disk at 85 % stays quiet, and notifies again after it has cleared', async () => {
    const m = await boot();
    m.setDiskPct(85);
    await m.run('watch');
    expect(m.host.notified).toHaveLength(0);
    m.setDiskPct(90);
    await m.run('watch');
    m.setDiskPct(50);
    await m.run('watch');
    m.setDiskPct(90);
    await m.run('watch');
    expect(m.host.notified).toHaveLength(2);
  });

  it('temp must exceed twice before notifying', async () => {
    const m = await boot();
    m.setTemp(81);
    await m.run('watch');
    expect(m.host.notified).toHaveLength(0);
    await m.run('watch');
    expect(m.host.notified).toHaveLength(1);
    await m.run('watch');
    expect(m.host.notified).toHaveLength(1);
  });

  it('a cool run between two hot ones resets the temperature count', async () => {
    const m = await boot();
    m.setTemp(81);
    await m.run('watch');
    m.setTemp(70);
    await m.run('watch');
    m.setTemp(81);
    await m.run('watch');
    expect(m.host.notified).toHaveLength(0);
  });

  it('memory over 90 % needs two runs', async () => {
    const m = await boot();
    m.setMemPct(95);
    await m.run('watch');
    expect(m.host.notified).toHaveLength(0);
    await m.run('watch');
    expect(m.host.notified).toHaveLength(1);
  });

  it('backup older than 48 h notifies; none configured or a fresh one does not', async () => {
    const m = await boot();
    await m.run('watch');
    expect(m.host.notified).toHaveLength(0); // no backups directory

    mkdirSync(`${m.root}/data/backups`);
    await m.run('watch');
    expect(m.host.notified).toHaveLength(0); // empty directory: not configured

    const fresh = `${m.root}/data/backups/a.db`;
    writeFileSync(fresh, 'x');
    utimesSync(fresh, new Date(NOW.getTime() - 47 * HOUR), new Date(NOW.getTime() - 47 * HOUR));
    await m.run('watch');
    expect(m.host.notified).toHaveLength(0);

    utimesSync(fresh, new Date(NOW.getTime() - 49 * HOUR), new Date(NOW.getTime() - 49 * HOUR));
    await m.run('watch');
    expect(m.host.notified).toHaveLength(1);
    expect(m.host.notified[0]?.dedupeKey).toBe('server-health:backup');
  });
});

describe('cpu readings', () => {
  const cpuRows = (m: Awaited<ReturnType<typeof boot>>) =>
    m.host.store.db.all<{ v: number }>("SELECT v FROM m_server_health_samples WHERE series = 'cpu' ORDER BY t").map((r) => r.v);

  it('a sample run right after a watch run still measures against the previous sample reading', async () => {
    const m = await boot(); // both jobs start from user 0 / idle 1000
    m.setStat(stat(50, 1050));
    await m.run('sample'); // 50 of 100 jiffies busy
    m.host.advance(1000);
    m.setStat(stat(50, 1100));
    await m.run('watch'); // against its own seed: 50 of 150
    m.setStat(stat(100, 1200));
    m.host.advance(29_000);
    await m.run('sample'); // against 50/1050: 50 of 200, not against the watch reading
    expect(cpuRows(m)).toEqual([50, 33.3, 25]);
  });

  it('without a previous /proc/stat reading the first run has no cpu value, the next one has', async () => {
    const m = await boot({ noStat: true });
    m.setStat(stat(0, 1000));
    await m.run('sample');
    expect(cpuRows(m)).toEqual([]);
    expect((m.host.pushed[0]?.data as { cpuPct: number | null }).cpuPct).toBeNull();
    m.setStat(stat(100, 1100));
    m.host.advance(30_000);
    await m.run('sample');
    expect(cpuRows(m)).toEqual([50]);
  });
});

describe('sample job', () => {
  it('watch stores its readings too', async () => {
    const m = await boot();
    await m.run('watch');
    expect(m.host.store.db.all<{ series: string }>('SELECT series FROM m_server_health_samples ORDER BY series').map((r) => r.series)).toEqual(['cpu', 'disk', 'mem', 'temp']);
  });

  it('stores the four series in one batch and pushes the snapshot once', async () => {
    const m = await boot();
    await m.run('sample');
    const rows = m.host.store.db.all<{ series: string; res: number; t: number }>('SELECT series, res, t FROM m_server_health_samples ORDER BY series');
    expect(rows.map((r) => r.series)).toEqual(['cpu', 'disk', 'mem', 'temp']);
    expect(rows.every((r) => r.res === 0 && r.t === NOW.getTime())).toBe(true);
    expect(m.host.pushed).toHaveLength(1);
    expect(m.host.pushed[0]).toMatchObject({ instanceId: null, data: { memPct: 75, tempC: 47.5, diskPct: 50, appRssMb: 100 } });
  });

  it('skips the temp series when there is no thermal zone', async () => {
    const m = await boot();
    rmSync(`${m.root}/sys/class/thermal`, { recursive: true });
    await m.run('sample');
    expect(m.host.store.db.all('SELECT 1 FROM m_server_health_samples WHERE series = ?', ['temp'])).toHaveLength(0);
  });
});

describe('history and compact', () => {
  const insert = (m: Awaited<ReturnType<typeof boot>>, res: number, t: number, v: number, series = 'cpu'): void => {
    m.host.store.db.run('INSERT INTO m_server_health_samples (series, res, t, v) VALUES (?, ?, ?, ?)', [series, res, t, v]);
  };

  it('returns raw points for the last 24 h, oldest first, within the requested range', async () => {
    const m = await boot();
    const t0 = NOW.getTime();
    insert(m, 0, t0 - 2 * HOUR, 10);
    insert(m, 0, t0 - HOUR, 20);
    insert(m, 0, t0 - 5 * HOUR, 5);
    const res = await m.router.call('GET', '/history', { level: 'view', query: { series: 'cpu', from: String(t0 - 3 * HOUR) } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ series: 'cpu', points: [[t0 - 2 * HOUR, 10], [t0 - HOUR, 20]] });
  });

  it('never returns more than 600 points', async () => {
    const m = await boot();
    const t0 = NOW.getTime();
    m.host.store.db.transaction(() => {
      for (let i = 0; i < 2000; i++) insert(m, 0, t0 - 20 * HOUR + i * 30_000, i % 100);
    });
    const res = await m.router.call('GET', '/history', { level: 'view', query: { series: 'cpu', from: String(t0 - 21 * HOUR) } });
    expect((res.body as { points: unknown[] }).points.length).toBeLessThanOrEqual(600);
    expect((res.body as { points: unknown[] }).points.length).toBeGreaterThan(100);
  });

  it('uses the minute tier beyond 24 h and the hour tier beyond 30 d', async () => {
    const m = await boot();
    const t0 = NOW.getTime();
    insert(m, 0, t0 - 3 * 24 * HOUR, 1);
    insert(m, 1, t0 - 3 * 24 * HOUR, 2);
    insert(m, 2, t0 - 3 * 24 * HOUR, 3);
    insert(m, 2, t0 - 40 * 24 * HOUR, 4);
    const week = await m.router.call('GET', '/history', { level: 'view', query: { series: 'cpu', from: String(t0 - 7 * 24 * HOUR) } });
    expect((week.body as { points: unknown[] }).points).toEqual([[t0 - 3 * 24 * HOUR, 2]]);
    const year = await m.router.call('GET', '/history', { level: 'view', query: { series: 'cpu', from: String(t0 - 60 * 24 * HOUR) } });
    expect((year.body as { points: unknown[] }).points).toEqual([[t0 - 40 * 24 * HOUR, 4], [t0 - 3 * 24 * HOUR, 3]]);
  });

  it('compact after a long stop still rolls up raw rows older than 25 h and minute rows older than 72 h', async () => {
    const m = await boot();
    const t0 = NOW.getTime();
    const rawOld = t0 - 30 * HOUR; // the job did not run for hours: these were never rolled up
    insert(m, 0, rawOld, 10);
    insert(m, 0, rawOld + 30_000, 30);
    const minOld = t0 - 10 * 24 * HOUR;
    insert(m, 1, minOld, 4);
    insert(m, 1, minOld + 60_000, 6);
    await m.run('compact');
    const at = (res: number) =>
      m.host.store.db.all<{ t: number; v: number }>('SELECT t, v FROM m_server_health_samples WHERE series = ? AND res = ? ORDER BY t', ['cpu', res]);
    expect(at(0)).toEqual([]);
    expect(at(1)).toEqual([{ t: minOld, v: 4 }, { t: minOld + 60_000, v: 6 }, { t: rawOld, v: 20 }].sort((a, b) => a.t - b.t));
    expect(at(2)).toEqual([{ t: minOld, v: 5 }, { t: rawOld, v: 20 }].sort((a, b) => a.t - b.t));
  });

  it('history continues with finer tiers after the last rolled-up bucket, within 600 points', async () => {
    const m = await boot();
    const t0 = NOW.getTime();
    insert(m, 2, t0 - 40 * 24 * HOUR, 1); // hour tier
    insert(m, 2, t0 - 10 * HOUR, 2); // last hour row
    insert(m, 1, t0 - 10 * HOUR + 60_000, 99); // inside the rolled-up hour: not repeated
    insert(m, 1, t0 - 6 * HOUR, 3); // newer minute rows
    insert(m, 1, t0 - 3 * HOUR, 4); // last minute row
    insert(m, 0, t0 - 3 * HOUR + 30_000, 98); // inside the rolled-up minute range: not repeated
    insert(m, 0, t0 - HOUR, 5); // newest, raw only
    // the slices (41 d / 600 = 1.6 h) keep these apart
    const res = await m.router.call('GET', '/history', { level: 'view', query: { series: 'cpu', from: String(t0 - 41 * 24 * HOUR) } });
    expect((res.body as { points: unknown[] }).points).toEqual([
      [t0 - 40 * 24 * HOUR, 1],
      [t0 - 10 * HOUR, 2],
      [t0 - 6 * HOUR, 3],
      [t0 - 3 * HOUR, 4],
      [t0 - HOUR, 5],
    ]);
    for (let i = 0; i < 3000; i++) insert(m, 1, t0 - 20 * 24 * HOUR + i * 60_000, i % 50);
    const many = await m.router.call('GET', '/history', { level: 'view', query: { series: 'cpu', from: String(t0 - 30 * 24 * HOUR) } });
    expect((many.body as { points: unknown[] }).points.length).toBeLessThanOrEqual(600);
  });

  it('rejects an unknown series with 422 and a reversed range', async () => {
    const m = await boot();
    expect((await m.router.call('GET', '/history', { level: 'view', query: { series: 'gpu' } })).status).toBe(422);
    expect((await m.router.call('GET', '/history', { level: 'view', query: { series: 'cpu', from: '10', to: '5' } })).status).toBe(422);
  });

  it('compact rolls raw into minute and hour averages and deletes what is past retention', async () => {
    const m = await boot();
    const t0 = NOW.getTime(); // 12:00:00 sharp
    // two raw samples in one old minute (25 h ago -> past raw retention, inside the roll-up window)
    const old = t0 - 25 * HOUR;
    insert(m, 0, old, 10);
    insert(m, 0, old + 30_000, 20);
    // a raw sample 10 minutes ago stays raw but also gets a minute average
    insert(m, 0, t0 - 600_000, 40);
    // minute rows: one 40 d ago (past retention: averaged into an hour row, then deleted), two 5 h ago
    insert(m, 1, t0 - 40 * 24 * HOUR, 1);
    insert(m, 1, t0 - 5 * HOUR, 7);
    insert(m, 1, t0 - 5 * HOUR + 60_000, 9);
    // an hour row older than a year
    insert(m, 2, t0 - 400 * 24 * HOUR, 99);

    await m.run('compact');
    const at = (res: number) =>
      m.host.store.db.all<{ t: number; v: number }>('SELECT t, v FROM m_server_health_samples WHERE series = ? AND res = ? ORDER BY t', ['cpu', res]);
    expect(at(0)).toEqual([{ t: t0 - 600_000, v: 40 }]);
    expect(at(1)).toEqual([
      { t: old, v: 15 },
      { t: t0 - 5 * HOUR, v: 7 },
      { t: t0 - 5 * HOUR + 60_000, v: 9 },
      { t: t0 - 600_000, v: 40 },
    ]);
    expect(at(2)).toEqual([{ t: t0 - 40 * 24 * HOUR, v: 1 }, { t: old, v: 15 }, { t: t0 - 5 * HOUR, v: 8 }, { t: t0 - HOUR, v: 40 }]);

    // idempotent
    await m.run('compact');
    expect(at(1)).toHaveLength(4);
    expect(at(2)).toHaveLength(4);
  });
});
