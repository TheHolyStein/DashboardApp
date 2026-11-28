import { DashError, type HostServices } from '@dash/contract';
import type { Config } from '../manifest.js';
import type { DiskStatus, NasAdapter, NasReading, VolumeStatus } from './adapter.js';

// The proposed `host.snmp` (see CONTRACT-REQUEST.md). Local copy until the contract has it.
export interface SnmpTarget {
  rule: 'lanDevice';
  host: string;
  port?: number;
  community: string;
}
export interface SnmpVarbind {
  oid: string;
  value: string | number;
}
export interface HostSnmp {
  get(target: SnmpTarget, oids: string[]): Promise<SnmpVarbind[]>;
  walk(target: SnmpTarget, rootOid: string): Promise<SnmpVarbind[]>;
}

const SYS_UPTIME = '1.3.6.1.2.1.1.3.0'; // hundredths of a second
const SYNO = '1.3.6.1.4.1.6574';
const OID = {
  temperature: `${SYNO}.1.2.0`,
  model: `${SYNO}.1.5.1.0`,
  version: `${SYNO}.1.5.3.0`,
  disks: `${SYNO}.2.1.1`, // columns: 2 id, 3 model, 5 status, 6 temperature
  raids: `${SYNO}.3.1.1`, // columns: 2 name, 3 status
  storage: '1.3.6.1.2.1.25.2.3.1', // HOST-RESOURCES hrStorageEntry: 3 descr, 4 unit, 5 size, 6 used
} as const;

/** Synology diskStatus: 1 normal, 2 initialized, 3 not initialized, 4 system partition failed, 5 crashed. */
function diskStatus(n: number): DiskStatus {
  if (n === 1 || n === 2) return 'normal';
  if (n === 4) return 'warning';
  if (n === 5) return 'failed';
  return 'unknown';
}

/** Synology raidStatus: 1 normal, 11 degrade, 12 crashed; the rest are transitional states (repairing, syncing ...) and read as unknown. */
function raidStatus(n: number): VolumeStatus {
  if (n === 1) return 'normal';
  if (n === 11) return 'degraded';
  if (n === 12) return 'crashed';
  return 'unknown';
}

const text = (v: string | number | undefined): string => (v === undefined ? '' : String(v));
const numeric = (v: string | number | undefined): number | null => {
  const n = typeof v === 'number' ? v : v === undefined || v.trim() === '' ? Number.NaN : Number(v);
  return Number.isFinite(n) ? n : null;
};

/** `column.index` rows of a table walk, as a map index -> column -> value. */
function table(rows: SnmpVarbind[], root: string): Map<string, Map<number, string | number>> {
  const out = new Map<string, Map<number, string | number>>();
  const prefix = `${root}.`;
  for (const r of rows) {
    if (!r.oid.startsWith(prefix)) continue;
    const [col, ...rest] = r.oid.slice(prefix.length).split('.');
    const column = Number(col);
    const index = rest.join('.');
    if (!Number.isInteger(column) || index === '') continue;
    const row = out.get(index) ?? new Map<number, string | number>();
    row.set(column, r.value);
    out.set(index, row);
  }
  return out;
}

const byIndex = (a: [string, unknown], b: [string, unknown]): number => Number(a[0]) - Number(b[0]) || a[0].localeCompare(b[0]);

export function mapSnmp(scalars: SnmpVarbind[], disks: SnmpVarbind[], raids: SnmpVarbind[], storage: SnmpVarbind[]): NasReading {
  const scalar = new Map(scalars.map((s) => [s.oid, s.value]));
  const hr = [...table(storage, OID.storage).values()];
  const volumes = [...table(raids, OID.raids)].sort(byIndex).map(([index, row], i) => {
    const name = text(row.get(2)) || `Volume ${i + 1}`;
    const n = /(\d+)\s*$/.exec(name)?.[1] ?? String(Number(index) + 1);
    const use = hr.find((r) => text(r.get(3)) === `/volume${n}`);
    const unit = numeric(use?.get(4)) ?? 0;
    return {
      id: `volume_${n}`,
      name,
      status: raidStatus(numeric(row.get(3)) ?? 0),
      usedBytes: (numeric(use?.get(6)) ?? 0) * unit,
      totalBytes: (numeric(use?.get(5)) ?? 0) * unit,
      raid: 'unknown', // the Synology RAID MIB has no RAID level
    };
  });
  return {
    model: text(scalar.get(OID.model)) || 'NAS',
    dsmVersion: text(scalar.get(OID.version)),
    uptimeSec: Math.floor((numeric(scalar.get(SYS_UPTIME)) ?? 0) / 100),
    tempC: numeric(scalar.get(OID.temperature)),
    volumes,
    disks: [...table(disks, OID.disks)].sort(byIndex).map(([index, row]) => ({
      id: `disk${index}`,
      name: text(row.get(2)) || `Disk ${Number(index) + 1}`,
      model: text(row.get(3)).trim(),
      status: diskStatus(numeric(row.get(5)) ?? 0),
      smart: 'n/a', // SMART attributes are not in the MIB
      tempC: numeric(row.get(6)),
      badSectors: null,
    })),
  };
}

/** Reads a Synology NAS over SNMP v2c. Not wired in until the host offers `snmp` (CONTRACT-REQUEST.md). */
export function createSnmpAdapter(snmp: HostSnmp): NasAdapter {
  return {
    async read(host: HostServices, cfg: Config): Promise<NasReading> {
      const target = cfg.lanHosts[0];
      if (!target) throw new DashError('invalid', 'NAS address is not configured');
      const community = await host.secrets.get('community');
      if (!community) throw new DashError('invalid', 'SNMP community is not set');
      const t: SnmpTarget = { rule: 'lanDevice', host: target, port: 161, community };
      const scalars = await snmp.get(t, [SYS_UPTIME, OID.temperature, OID.model, OID.version]);
      const disks = await snmp.walk(t, OID.disks);
      const raids = await snmp.walk(t, OID.raids);
      const storage = await snmp.walk(t, OID.storage);
      return mapSnmp(scalars, disks, raids, storage);
    },
  };
}
