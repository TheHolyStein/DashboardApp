import { expect, it } from 'vitest';
import { openDb } from '../../src/core/db.ts';
import { createHost } from '../../src/core/modules/host.ts';
import { testAuth } from './helpers.ts';
import { fakeHostDeps, manifestFor } from './module-env.ts';

it('host.paths.dataDir is the configured data dir and cannot be reassigned', () => {
  const m = manifestFor('pathy');
  const host = createHost('pathy', { ...fakeHostDeps(openDb(':memory:'), testAuth({ users: {} })).deps(m), dataDir: '/srv/dash/data' });
  expect(host.paths.dataDir).toBe('/srv/dash/data');
  expect(() => {
    (host.paths as { dataDir: string }).dataDir = '/etc';
  }).toThrow();
});
