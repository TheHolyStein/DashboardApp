/* eslint-disable @typescript-eslint/require-await */
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import Fastify, { type FastifyInstance } from 'fastify';
import { DEFAULT_LOGGER, buildApp } from '../../src/core/app.ts';
import { loadConfig } from '../../src/core/config.ts';
import { openDb } from '../../src/core/db.ts';
import { migrateCore } from '../../src/core/migrate.ts';
import { stubAuth } from './helpers.ts';
import { makeModuleEnv, serverFor, type ModuleEnv } from './module-env.ts';

const envs: ModuleEnv[] = [];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (envs.length) await envs.pop()!.app.close();
  while (apps.length) await apps.pop()!.close();
});
async function env(...args: Parameters<typeof makeModuleEnv>): Promise<ModuleEnv> {
  const e = await makeModuleEnv(...args);
  envs.push(e);
  return e;
}

describe('router gate: handler is not reached on denial', () => {
  const handler = vi.fn(async () => ({ ok: true }));
  const mod = () =>
    serverFor('gate', (r) => {
      r.post('/w', { level: 'view', body: z.object({ n: z.number() }) }, handler);
      r.post('/e', { level: 'edit' }, handler);
    });

  it('missing CSRF -> 403, handler not called, even with an invalid body (no 422 first)', async () => {
    handler.mockClear();
    const e = await env([mod()]);
    const h = { 'x-test-user': 'alice' };
    const noCsrf = await e.app.inject({ method: 'POST', url: '/api/m/gate/w', headers: h, payload: { n: 1 } });
    expect(noCsrf.statusCode).toBe(403);
    const badBody = await e.app.inject({ method: 'POST', url: '/api/m/gate/w', headers: h, payload: { n: 'x' } });
    expect(badBody.statusCode).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('view user on edit route and level none -> 403, handler not called', async () => {
    handler.mockClear();
    const e = await env([mod()], { grants: { 'alice:gate': 'view', 'bob:gate': 'none' } });
    for (const user of ['alice', 'bob']) {
      const res = await e.app.inject({
        method: 'POST', url: '/api/m/gate/e', headers: { 'x-test-user': user, 'x-csrf': `csrf-${user}` },
      });
      expect(res.statusCode).toBe(403);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it('a module registering a wildcard route does not abort buildApp', async () => {
    const e = await env([serverFor('wild', (r) => r.get('/*', { level: 'view' }, async () => ({ w: 1 })))]);
    const res = await e.app.inject({ url: '/api/m/wild/anything', headers: { 'x-test-user': 'alice' } });
    expect(res.statusCode).toBe(200);
    expect((await e.app.inject({ url: '/api/m/wild/x' })).statusCode).toBe(401);
  });
});

describe('app error handling and logging', () => {
  async function plain(logger: Parameters<typeof buildApp>[0]['logger'] = false): Promise<FastifyInstance> {
    const db = openDb(':memory:');
    migrateCore(db);
    const app = await buildApp({ config: loadConfig({ NODE_ENV: 'test' }), db, auth: stubAuth(), modules: [], logger });
    apps.push(app);
    return app;
  }

  it('security headers are present on a 413', async () => {
    const app = await plain();
    app.post('/api/echo', (r) => r.body);
    const res = await app.inject({
      method: 'POST', url: '/api/echo', headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ a: 'x'.repeat(1024 * 1024 + 10) }),
    });
    expect(res.statusCode).toBe(413);
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('a 500 is logged with its error but the response carries no detail', async () => {
    const lines: string[] = [];
    const stream = new Writable({ write(c, _e, cb) { lines.push(String(c)); cb(); } });
    const app = await plain({ level: 'info', stream });
    app.get('/api/boom', () => { throw new Error('secret db detail'); });
    const res = await app.inject({ url: '/api/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('secret db detail');
    expect(lines.join('')).toContain('secret db detail');
  });

  it('the default redact paths hide authorization, cookies and request bodies', async () => {
    const lines: string[] = [];
    const stream = new Writable({ write(c, _e, cb) { lines.push(String(c)); cb(); } });
    const app = Fastify({ logger: { ...DEFAULT_LOGGER, stream, serializers: { req: (r: object) => r } } as never });
    await app.ready();
    app.log.info({ req: { headers: { authorization: 'Bearer tok-1', cookie: 'sid=cookie-1', 'set-cookie': 'sc-1' }, body: { pw: 'body-1' } } }, 'x');
    await app.close();
    const out = lines.join('');
    for (const secret of ['tok-1', 'cookie-1', 'sc-1', 'body-1']) expect(out).not.toContain(secret);
    expect(out).toContain('[redacted]');
  });
});
