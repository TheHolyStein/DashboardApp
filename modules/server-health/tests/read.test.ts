import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cpuPct, diskPct, memPct, readSnapshot, type Sources } from '../server/read.js';

const dir = import.meta.dirname + '/../fixtures';
const stat1 = readFileSync(`${dir}/proc/stat.1`, 'utf8');
const stat2 = readFileSync(`${dir}/proc/stat.2`, 'utf8');
const statfs = JSON.parse(readFileSync(`${dir}/statfs.json`, 'utf8')) as Awaited<ReturnType<Sources['statfs']>>;

const sources = (over: Partial<Sources> = {}): Sources => ({
  procDir: `${dir}/proc`,
  sysDir: `${dir}/sys`,
  dataDir: `${dir}/no-backups-here`,
  statfs: () => Promise.resolve(statfs),
  rssBytes: () => 120.5 * 1048576,
  ...over,
});

describe('parsers', () => {
  it('cpuPct from two fixtures equals expected', () => {
    // total 10000 -> 11000, idle+iowait 8500 -> 9000: busy 500 of 1000
    expect(cpuPct(stat1, stat2)).toBe(50);
    expect(cpuPct(stat2, stat2)).toBe(0);
  });

  it('memPct uses MemAvailable', () => {
    expect(memPct(readFileSync(`${dir}/proc/meminfo`, 'utf8'))).toBe(75);
  });

  it('diskPct is used / (used + available) like df', () => {
    expect(diskPct(statfs)).toBe(86);
  });
});

describe('readSnapshot', () => {
  it('reads the fixtures into a snapshot', async () => {
    const { snapshot } = await readSnapshot(sources(), stat1);
    expect(snapshot).toEqual({
      cpuPct: expect.any(Number) as number,
      memPct: 75,
      tempC: 47.5,
      diskPct: 86,
      uptimeSec: 93784,
      load1: 0.42,
      lastBackupAt: null,
      appRssMb: 120.5,
    });
  });

  it('missing thermal zone → tempC null', async () => {
    const { snapshot } = await readSnapshot(sources({ sysDir: `${dir}/sys-empty` }), stat1);
    expect(snapshot.tempC).toBeNull();
  });
});
