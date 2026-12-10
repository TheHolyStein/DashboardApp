import { describe, expect, it } from 'vitest';
import type { ModuleManifest } from '@dash/contract';
import { openDb } from '../../src/core/db.ts';
import { migrateCore } from '../../src/core/migrate.ts';
import { createSnapshots } from '../../src/core/snapshots.ts';
import { manifestFor, silentLogger } from './module-env.ts';

const T0 = Date.parse('2026-11-12T10:00:00.000Z');
const job = [{ name: 'poll', intervalSec: 60, mode: 'always', per: 'module' }] as const;

function setup(since: { value: string | null }) {
  const db = openDb(':memory:');
  migrateCore(db);
  const manifests: ModuleManifest[] = [
    manifestFor('weather', { jobs: [...job], outbound: [{ kind: 'host', host: 'api.example.org' }] }),
    manifestFor('wled', { jobs: [...job], outbound: [{ kind: 'lanDevice' }] }),
    manifestFor('notes', { jobs: [...job], outbound: [] }),
    manifestFor('network', { jobs: [...job], outbound: [{ kind: 'publicUrl' }] }),
    manifestFor('mixed', { jobs: [...job], outbound: [{ kind: 'lanDevice' }, { kind: 'publicUrl' }] }),
  ];
  let clock = T0;
  const snaps = createSnapshots({
    db, now: () => new Date(clock), manifests: (id) => manifests.find((m) => m.id === id), logger: silentLogger,
    onStored: () => {}, offlineSince: () => since.value,
  });
  for (const m of manifests) snaps.push(m.id, 'i1', { v: 1 });
  return { snaps, advance: (ms: number) => void (clock += ms) };
}

describe('snapshots while the internet is down', () => {
  it('modules with a non-LAN outbound rule are stale and carry offlineSince; others are unchanged', () => {
    const since = { value: null as string | null };
    const { snaps } = setup(since);
    const dto = (id: string) => snaps.toDto(snaps.get(id, 'i1')!, 'i1');
    expect(dto('weather')).not.toHaveProperty('offlineSince');
    since.value = '2026-11-12T09:59:00.000Z';
    expect(dto('weather')).toMatchObject({ stale: true, offlineSince: since.value });
    expect(dto('mixed')).toMatchObject({ stale: true, offlineSince: since.value });
    expect(dto('wled')).toMatchObject({ stale: false });
    expect(dto('wled')).not.toHaveProperty('offlineSince');
    expect(dto('notes')).toMatchObject({ stale: false });
    expect(dto('notes')).not.toHaveProperty('offlineSince');
    expect(dto('network')).toMatchObject({ stale: false });
    expect(dto('network')).not.toHaveProperty('offlineSince');
    since.value = null;
    expect(dto('weather')).toMatchObject({ stale: false });
    expect(dto('weather')).not.toHaveProperty('offlineSince');
  });
});
