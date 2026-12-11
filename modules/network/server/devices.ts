import type { HostServices, ModuleDb } from '@dash/contract';
import type { Config, DeviceView } from '../manifest.js';
import type { ArpDevice } from './netscan-client.js';
import { isRandomMac, normalizeMac, vendorOf } from './oui.js';

/** `m_network_known`: the module cannot write its admin config, so names given in the detail pane live here and win over `config.knownDevices`. */
export const MIGRATION_DEVICES = `CREATE TABLE m_network_devices (
  mac TEXT PRIMARY KEY,
  ip TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  vendor TEXT
);
CREATE INDEX m_network_devices_seen ON m_network_devices (last_seen);
CREATE TABLE m_network_known (
  mac TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL
);`;

const BASELINE_KEY = 'devices.baselined';
const RANDOM_ALERT_KEY = 'devices.randomAlertAt';
const DAY_MS = 86_400_000;
/** A device counts as present when a scan saw it within this window (three scan intervals). */
export const PRESENT_MS = 15 * 60_000;
export const PRUNE_MS = 365 * DAY_MS;

interface DeviceRow {
  mac: string;
  ip: string;
  first_seen: string;
  last_seen: string;
  vendor: string | null;
}
interface KnownName {
  name: string;
  icon: string;
}
interface KnownRow extends KnownName {
  mac: string;
}

export function knownMap(db: ModuleDb, config: Config): Map<string, KnownName> {
  const map = new Map<string, KnownName>();
  for (const k of config.knownDevices) {
    const mac = normalizeMac(k.mac);
    if (mac) map.set(mac, { name: k.name, icon: k.icon });
  }
  for (const k of db.all<KnownRow>('SELECT mac, name, icon FROM m_network_known')) map.set(k.mac, { name: k.name, icon: k.icon });
  return map;
}

export function listDevices(db: ModuleDb, config: Config): DeviceView[] {
  const known = knownMap(db, config);
  return db.all<DeviceRow>('SELECT mac, ip, first_seen, last_seen, vendor FROM m_network_devices ORDER BY last_seen DESC, mac').map((d) => {
    const k = known.get(d.mac);
    return {
      mac: d.mac,
      ip: d.ip,
      vendor: d.vendor,
      firstSeen: d.first_seen,
      lastSeen: d.last_seen,
      random: isRandomMac(d.mac),
      known: k !== undefined,
      name: k?.name ?? null,
      icon: k?.icon ?? null,
    };
  });
}

export function countPresent(db: ModuleDb, config: Config, nowMs: number): { known: number; unknown: number } {
  const known = knownMap(db, config);
  const since = new Date(nowMs - PRESENT_MS).toISOString();
  const rows = db.all<{ mac: string }>('SELECT mac FROM m_network_devices WHERE last_seen >= ?', [since]);
  const k = rows.filter((r) => known.has(r.mac)).length;
  return { known: k, unknown: rows.length - k };
}

/**
 * Applies one scan: upserts every device and alerts for MACs that are new, not known, and (for randomised MACs) not
 * throttled. The very first scan only fills the table (otherwise every device already on the network would alert).
 * Returns the alerted MACs.
 */
export async function applyScan(host: HostServices, config: Config, scan: ArpDevice[]): Promise<string[]> {
  const db = host.store.db;
  const nowIso = host.now().toISOString();
  const nowMs = host.now().getTime();
  const baselined = (await host.store.get<boolean>(BASELINE_KEY)) === true;
  const known = knownMap(db, config);
  const fresh: Array<{ mac: string; ip: string; vendor: string | null }> = [];
  db.transaction(() => {
    for (const d of scan) {
      const mac = normalizeMac(d.mac);
      if (!mac) continue;
      const vendor = vendorOf(mac);
      const exists = db.get<{ mac: string }>('SELECT mac FROM m_network_devices WHERE mac = ?', [mac]);
      if (exists) {
        db.run('UPDATE m_network_devices SET ip = ?, last_seen = ?, vendor = ? WHERE mac = ?', [d.ip, nowIso, vendor, mac]);
      } else {
        db.run('INSERT INTO m_network_devices (mac, ip, first_seen, last_seen, vendor) VALUES (?, ?, ?, ?, ?)', [mac, d.ip, nowIso, nowIso, vendor]);
        fresh.push({ mac, ip: d.ip, vendor });
      }
    }
  });
  if (!baselined) {
    // An empty first answer (scan not warmed up yet) must not count, or every device would alert next time.
    if (scan.length > 0) await host.store.set(BASELINE_KEY, true);
    return [];
  }
  if (!config.alertUnknown) return [];
  const alerted: string[] = [];
  let lastRandom = (await host.store.get<number>(RANDOM_ALERT_KEY)) ?? 0;
  for (const d of fresh) {
    if (known.has(d.mac)) continue;
    if (isRandomMac(d.mac)) {
      if (nowMs - lastRandom < DAY_MS) continue;
      lastRandom = nowMs;
      await host.store.set(RANDOM_ALERT_KEY, nowMs);
    }
    host.bus.publish('net.device.unknown', { mac: d.mac, ip: d.ip, vendor: d.vendor });
    host.notify({
      level: 'warn',
      title: 'Unknown device on the network',
      body: `${d.vendor ?? 'Unknown vendor'}, ${d.mac}, ${d.ip}`,
      titleKey: 'm.network.notify.unknown',
      bodyKey: 'm.network.notify.unknownBody',
      vars: { vendor: d.vendor ?? '?', mac: d.mac, ip: d.ip },
      dedupeKey: `net.unknown.${d.mac}`,
    });
    alerted.push(d.mac);
  }
  return alerted;
}

/** Forgets devices not seen for a year (never a named one), so rotating private MACs do not pile up. */
export function pruneDevices(db: ModuleDb, nowMs: number): void {
  db.run('DELETE FROM m_network_devices WHERE last_seen < ? AND mac NOT IN (SELECT mac FROM m_network_known)', [new Date(nowMs - PRUNE_MS).toISOString()]);
}

export function nameDevice(db: ModuleDb, mac: string, name: string, icon: string): boolean {
  if (!db.get('SELECT mac FROM m_network_devices WHERE mac = ?', [mac])) return false;
  db.run('INSERT INTO m_network_known (mac, name, icon) VALUES (?, ?, ?) ON CONFLICT(mac) DO UPDATE SET name = excluded.name, icon = excluded.icon', [mac, name, icon]);
  return true;
}

export function unnameDevice(db: ModuleDb, mac: string): void {
  db.run('DELETE FROM m_network_known WHERE mac = ?', [mac]);
}
