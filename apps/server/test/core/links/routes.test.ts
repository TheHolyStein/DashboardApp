/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { afterEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import { openDb } from '../../../src/core/db.ts';
import { errorHandler } from '../../../src/core/errors.ts';
import type { FeatureDeps } from '../../../src/core/features.ts';
import { createLinksFeature } from '../../../src/core/links/index.ts';
import type { Link } from '../../../src/core/links/registry.ts';
import { migrateCore } from '../../../src/core/migrate.ts';
import { testAuth } from '../helpers.ts';
import { silentLogger } from '../module-env.ts';
import { USERS } from '../pages-env.ts';
import { createBus } from '../../../src/core/bus.ts';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
});

const probe: Link = {
  id: 'probe', name: 'Probe', description: 'd', needs: ['weather'], defaultOn: true,
  options: z.object({ n: z.number().int().min(1).max(9).default(3) }), on: {},
};

async function setup() {
  const db = openDb(':memory:');
  migrateCore(db);
  const auth = testAuth({ users: USERS });
  const audits: unknown[] = [];
  const deps = {
    db, auth, logger: silentLogger, now: () => new Date('2026-11-12T10:00:00.000Z'),
    bus: createBus({ manifests: () => undefined, logger: silentLogger }),
    modules: [{ id: 'weather', enabled: true, setupRan: true }],
    notifications: { notify: () => {} },
    audit: (a: unknown) => void audits.push(a),
  } as unknown as FeatureDeps;
  const feature = createLinksFeature(deps, [probe]);
  app = Fastify();
  app.setErrorHandler(errorHandler);
  await app.register(auth.plugin);
  feature.routes?.(app);
  const call = async (method: 'GET' | 'PUT', as: string, payload?: unknown) => {
    const res = await app!.inject({ method, url: '/api/admin/links', headers: { 'x-test-user': as, 'x-csrf': `csrf-${as}` }, ...(payload ? { payload: payload } : {}) });
    return { status: res.statusCode, json: res.json<any>() };
  };
  return { db, call, audits };
}

describe('/api/admin/links', () => {
  it('lists links with options; admin only', async () => {
    const e = await setup();
    expect((await e.call('GET', 'alice')).status).toBe(403);
    const r = await e.call('GET', 'root');
    expect(r.status).toBe(200);
    expect(r.json[0]).toMatchObject({ id: 'probe', enabled: true, available: true, values: { n: 3 } });
  });

  it('PUT stores the switch and validated options under core-links, audits, and rejects bad options', async () => {
    const e = await setup();
    expect((await e.call('PUT', 'alice', { id: 'probe', enabled: false })).status).toBe(403);
    const ok = await e.call('PUT', 'root', { id: 'probe', enabled: false, options: { n: 5 } });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ enabled: false, values: { n: 5 } });
    const raw = e.db.prepare("SELECT value FROM kv WHERE module_id = 'core-links' AND key = 'link.probe'").pluck().get() as string;
    expect(JSON.parse(raw)).toEqual({ enabled: false, options: { n: 5 } });
    expect(e.audits).toHaveLength(1);
    expect((await e.call('PUT', 'root', { id: 'probe', options: { n: 99 } })).status).toBe(422);
    expect((await e.call('PUT', 'root', { id: 'ghost', enabled: true })).status).toBe(404);
  });
});
