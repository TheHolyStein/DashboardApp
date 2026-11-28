import { promises as fs } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Snapshot } from '../manifest.js';

export type { Snapshot };

/** The shape `fs.statfs` returns (only what is used), so tests can inject a fixture. */
export interface StatFs {
  bsize: number;
  blocks: number;
  bfree: number;
  bavail: number;
}

/** Everything the module reads from the machine. Injectable so tests never touch the real /proc, /sys or disk. */
export interface Sources {
  procDir: string;
  sysDir: string;
  /** The dashboard's data directory: its filesystem is "the disk", and `<dataDir>/backups` holds the backups. */
  dataDir: string;
  statfs(path: string): Promise<StatFs>;
  rssBytes(): number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** statfs of the path, or of its nearest existing ancestor (the data dir may not exist yet on a fresh install). */
async function statfsNearest(path: string): Promise<StatFs> {
  let p = resolve(path);
  for (;;) {
    try {
      return await fs.statfs(p);
    } catch (err) {
      const up = dirname(p);
      if (up === p) throw err;
      p = up;
    }
  }
}

/** The single place that reads the environment: the data dir is `DASH_DATA_DIR` (the host has no accessor), like the core's default. */
export function defaultSources(env: Record<string, string | undefined> = process.env): Sources {
  return {
    procDir: '/proc',
    sysDir: '/sys',
    dataDir: env['DASH_DATA_DIR'] || './.data',
    statfs: statfsNearest,
    rssBytes: () => process.memoryUsage().rss,
  };
}

/** [busy, total] jiffies of the aggregate `cpu` line of /proc/stat (idle and iowait count as idle). */
function jiffies(stat: string): [busy: number, total: number] {
  const line = stat.split('\n').find((l) => /^cpu\s/.test(l));
  if (!line) return [0, 0];
  const f = line.trim().split(/\s+/).slice(1, 9).map(Number);
  const total = f.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  const idle = (f[3] ?? 0) + (f[4] ?? 0);
  return [total - idle, total];
}

/** CPU busy share (0..100, one decimal) between two /proc/stat readings. An empty `prev` gives the average since boot. */
export function cpuPct(prev: string, curr: string): number {
  const [pb, pt] = jiffies(prev);
  const [cb, ct] = jiffies(curr);
  const dt = ct - pt;
  if (dt <= 0) return 0;
  return round1(Math.min(100, Math.max(0, ((cb - pb) / dt) * 100)));
}

const kb = (meminfo: string, key: string): number => {
  const m = new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(meminfo);
  return m ? Number(m[1]) : 0;
};

/** Memory in use (0..100, one decimal): 1 − MemAvailable / MemTotal. */
export function memPct(meminfo: string): number {
  const total = kb(meminfo, 'MemTotal');
  if (total <= 0) return 0;
  return round1(Math.min(100, Math.max(0, (1 - kb(meminfo, 'MemAvailable') / total) * 100)));
}

/** Used share of the filesystem the way `df` counts it: used / (used + available to unprivileged users). */
export function diskPct(s: StatFs): number {
  const used = s.blocks - s.bfree;
  const denom = used + s.bavail;
  return denom <= 0 ? 0 : round1((used / denom) * 100);
}

/** Hottest thermal zone in °C, or null when the machine has none (VMs, containers). */
async function readTempC(sysDir: string): Promise<number | null> {
  const base = `${sysDir}/class/thermal`;
  let zones: string[];
  try {
    zones = (await fs.readdir(base)).filter((n) => n.startsWith('thermal_zone'));
  } catch {
    return null;
  }
  const temps: number[] = [];
  for (const z of zones) {
    try {
      const milli = Number((await fs.readFile(`${base}/${z}/temp`, 'utf8')).trim());
      if (Number.isFinite(milli)) temps.push(milli / 1000);
    } catch {
      // a zone that cannot be read is skipped
    }
  }
  return temps.length > 0 ? round1(Math.max(...temps)) : null;
}

/** Newest file in `<dataDir>/backups`, or null when the directory is missing or empty. Subdirectories are ignored. */
export async function lastBackupAt(dataDir: string): Promise<string | null> {
  const dir = `${dataDir}/backups`;
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return null;
  }
  let newest: number | null = null;
  for (const n of names) {
    try {
      const st = await fs.stat(`${dir}/${n}`);
      if (st.isFile() && (newest === null || st.mtimeMs > newest)) newest = st.mtimeMs;
    } catch {
      // vanished between readdir and stat
    }
  }
  return newest === null ? null : new Date(newest).toISOString();
}

/** One reading. `prevStat` is the previous /proc/stat text (or ''); the new text comes back to feed the next call. */
export async function readSnapshot(src: Sources, prevStat: string): Promise<{ snapshot: Snapshot; stat: string }> {
  const [stat, meminfo, uptime, loadavg, tempC, fsStat, backup] = await Promise.all([
    fs.readFile(`${src.procDir}/stat`, 'utf8'),
    fs.readFile(`${src.procDir}/meminfo`, 'utf8'),
    fs.readFile(`${src.procDir}/uptime`, 'utf8'),
    fs.readFile(`${src.procDir}/loadavg`, 'utf8'),
    readTempC(src.sysDir),
    src.statfs(src.dataDir),
    lastBackupAt(src.dataDir),
  ]);
  return {
    stat,
    snapshot: {
      cpuPct: prevStat === '' ? null : cpuPct(prevStat, stat),
      memPct: memPct(meminfo),
      tempC,
      diskPct: diskPct(fsStat),
      uptimeSec: Math.floor(Number(uptime.split(/\s+/)[0]) || 0),
      load1: Number(loadavg.split(/\s+/)[0]) || 0,
      lastBackupAt: backup,
      appRssMb: round1(src.rssBytes() / 1048576),
    },
  };
}
