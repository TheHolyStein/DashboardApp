import { describe, expect, it } from 'vitest';
import { openDb } from '../../src/core/db.ts';
import { migrateCore } from '../../src/core/migrate.ts';
import { createSnapshots, type StoredSnapshot } from '../../src/core/snapshots.ts';

function setup() {
  const db = openDb(':memory:');
  migrateCore(db);
  const stored: StoredSnapshot[] = [];
  const snaps = createSnapshots({
    db,
    now: () => new Date('2026-01-01T00:00:00Z'),
    manifests: () => undefined,
    logger: { debug() {}, info() {}, warn() {}, error() {} } as never,
    onStored: (_m, _i, s) => void stored.push(s),
  });
  return { snaps, stored };
}

describe('snapshots.push', () => {
  it('broadcasts exactly what get() reads back, also after an overwrite of a failed job', () => {
    const { snaps, stored } = setup();
    snaps.push('weather', 'i1', { a: [1, { b: 2 }] });
    expect(stored[0]).toEqual(snaps.get('weather', 'i1'));
    expect(stored[0]).toEqual({ moduleId: 'weather', instanceId: 'i1', data: { a: [1, { b: 2 }] }, updatedAt: '2026-01-01T00:00:00.000Z', jobOk: true });
    snaps.markJobFailed('weather', 'i1');
    expect(snaps.get('weather', 'i1')?.jobOk).toBe(false);
    snaps.push('weather', 'i1', { a: 2 });
    expect(stored[1]).toEqual(snaps.get('weather', 'i1'));
    expect(stored[1]?.jobOk).toBe(true);
  });

  it('moduleWide lists only instance-less rows', () => {
    const { snaps } = setup();
    snaps.push('m', null, { w: 1 });
    snaps.push('m', 'i1', { i: 1 });
    expect(snaps.moduleWide().map((s) => s.data)).toEqual([{ w: 1 }]);
    expect(snaps.moduleWide()).toHaveLength(1);
  });
});
