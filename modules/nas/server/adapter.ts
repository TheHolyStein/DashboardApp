import type { HostServices } from '@dash/contract';
import type { Config } from '../manifest.js';

export type VolumeStatus = 'normal' | 'degraded' | 'crashed' | 'unknown';
export type DiskStatus = 'normal' | 'warning' | 'failing' | 'failed' | 'unknown';

export interface NasReading {
  model: string;
  dsmVersion: string;
  uptimeSec: number;
  tempC: number | null;
  volumes: Array<{ id: string; name: string; status: VolumeStatus; usedBytes: number; totalBytes: number; raid: string }>;
  disks: Array<{ id: string; name: string; model: string; status: DiskStatus; smart: string; tempC: number | null; badSectors: number | null }>;
}

export interface NasAdapter {
  read(host: HostServices, cfg: Config): Promise<NasReading>;
}

export type Health = 'ok' | 'degraded' | 'failed';

/** Why the module cannot read yet. The tile shows a hint to the owner and a plain "not set up" to everyone else. */
export type SetupHint = 'host' | 'account' | 'password' | 'selfSigned' | 'snmpPending';

export type Snapshot =
  | { needsSetup: true; hint: SetupHint }
  | {
      needsSetup?: undefined;
      online: boolean;
      status: Health;
      detail: string;
      usedPct: number;
      freeBytes: number;
      tempC: number | null;
      disks: Array<{ name: string; status: string }>;
    };
