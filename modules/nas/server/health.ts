import type { Health, NasReading, Snapshot } from './adapter.js';

/** Any crashed volume or failed disk is `failed`; any degraded volume or warning/failing disk is `degraded`. */
export function overall(r: NasReading): { status: Health; detail: string } {
  const bad: string[] = [];
  let status: Health = 'ok';
  const raise = (to: Health): void => {
    if (to === 'failed' || status === 'ok') status = to;
  };
  for (const v of r.volumes) {
    if (v.status === 'crashed') raise('failed');
    else if (v.status === 'degraded') raise('degraded');
    else continue;
    bad.push(`${v.name} ${v.status}`);
  }
  for (const d of r.disks) {
    if (d.status === 'failed') raise('failed');
    else if (d.status === 'failing' || d.status === 'warning') raise('degraded');
    else continue;
    bad.push(`${d.name} ${d.status}`);
  }
  return { status, detail: bad.length === 0 ? 'All volumes and disks are healthy' : bad.join('; ') };
}

export const isBadDisk = (status: string): boolean => status === 'failing' || status === 'failed';

export type Online = Extract<Snapshot, { online: boolean }>;

export function toSnapshot(r: NasReading): Online {
  const { status, detail } = overall(r);
  const total = r.volumes.reduce((n, v) => n + v.totalBytes, 0);
  const used = r.volumes.reduce((n, v) => n + v.usedBytes, 0);
  return {
    online: true,
    status,
    detail,
    usedPct: total > 0 ? Math.round((used / total) * 100) : 0,
    freeBytes: Math.max(0, total - used),
    tempC: r.tempC,
    disks: r.disks.map((d) => ({ name: d.name, status: d.status })),
  };
}
