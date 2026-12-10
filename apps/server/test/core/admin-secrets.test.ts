/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access */
// Module secrets: write-only admin routes, never in module_state.config or any response, plaintext migrated.
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { HostServices } from '@dash/contract';
import { registerAdminModuleRoutes } from '../../src/core/admin-modules.ts';
import { migrateConfigSecrets } from '../../src/core/config-secrets.ts';
import { openDb } from '../../src/core/db.ts';
import { errorHandler } from '../../src/core/errors.ts';
import { migrateCore } from '../../src/core/migrate.ts';
import { loadModules } from '../../src/core/modules/loader.ts';
import { createSecretsFactory } from '../../src/core/secrets.ts';
import { testAuth } from './helpers.ts';
import { serverFor, silentLogger } from './module-env.ts';
import { USERS } from './pages-env.ts';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const SECRET = 'hunter2-very-secret';

async function env(seedConfig?: unknown) {
  const db = openDb(':memory:');
  migrateCore(db);
  if (seedConfig !== undefined) db.prepare('INSERT INTO module_state (module_id, config) VALUES (?, ?)').run('vault', JSON.stringify(seedConfig));
  const secrets = createSecretsFactory({ db, key: randomBytes(32) });
  const modules = await loadModules(
    [
      async () => ({
        default: serverFor('vault', undefined, {
          manifest: {
            secrets: [{ name: 'password', label: 'Password' }],
            config: z.object({
              url: z.string().default(''),
              derived: z.number().default(0).meta({ hidden: true }),
              apiKey: z.string().optional().meta({ widget: 'secret', label: 'API key' }),
              nested: z.object({ token: z.string().optional().meta({ widget: 'secret' }) }).default({}),
            }),
          },
        }),
      }),
    ],
    db,
    { logger: silentLogger, makeHost: () => ({ secrets: secrets('vault') }) as unknown as HostServices },
  );
  const auth = testAuth({ users: USERS });
  const audits: Array<{ action: string }> = [];
  app = Fastify();
  app.setErrorHandler(errorHandler);
  await app.register(auth.plugin);
  registerAdminModuleRoutes(app, {
    db,
    auth,
    modules,
    scheduler: { syncInstances: () => {}, register: () => {} },
    stream: { sendToUser: () => {}, sendSnapshot: () => {} },
    now: () => new Date('2026-11-12T10:00:00.000Z'),
    logger: silentLogger,
    audit: (a) => void audits.push(a),
  });
  const call = async (user: string, method: 'GET' | 'PUT' | 'DELETE', url: string, payload?: unknown, csrf = true) => {
    const res = await app!.inject({
      method,
      url,
      headers: { 'x-test-user': user, ...(csrf ? { 'x-csrf': `csrf-${user}` } : {}) },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
    return { status: res.statusCode, body: res.body, json: (): any => res.json() };
  };
  return { db, modules, secrets: secrets('vault'), call, audits };
}

describe('module secret routes', () => {
  it('writes and clears a declared secret; host.secrets sees it; GET lists only name/label/set', async () => {
    const e = await env();
    expect((await e.call('root', 'GET', '/api/admin/modules/vault/secrets')).json()).toEqual([
      { name: 'password', label: 'Password', set: false },
      { name: 'apiKey', label: 'API key', set: false },
      { name: 'nested.token', label: 'nested.token', set: false },
    ]);
    const put = await e.call('root', 'PUT', '/api/admin/modules/vault/secrets/password', { value: SECRET });
    expect(put.status).toBe(200);
    expect(put.body).not.toContain(SECRET);
    expect(await e.secrets.get('password')).toBe(SECRET);
    expect((await e.call('root', 'GET', '/api/admin/modules')).body).not.toContain(SECRET);
    const list = await e.call('root', 'GET', '/api/admin/modules/vault/secrets');
    expect(list.body).not.toContain(SECRET);
    expect(list.json()[0]).toEqual({ name: 'password', label: 'Password', set: true });
    expect((await e.call('root', 'DELETE', '/api/admin/modules/vault/secrets/password')).status).toBe(200);
    expect(await e.secrets.get('password')).toBeUndefined();
    expect(JSON.stringify(e.audits)).not.toContain(SECRET);
    expect(e.audits.map((a) => a.action)).toEqual(['admin.module.secret.set', 'admin.module.secret.clear']);
  });

  it('is admin only, CSRF protected, name-restricted and validates the body', async () => {
    const e = await env();
    for (const [m, u, b] of [['GET', '', undefined], ['PUT', '/password', { value: 'x' }], ['DELETE', '/password', undefined]] as const) {
      const r = await e.call('alice', m, `/api/admin/modules/vault/secrets${u}`, b);
      expect(r.status).toBe(403);
    }
    expect(await e.secrets.get('password')).toBeUndefined();
    expect((await e.call('root', 'PUT', '/api/admin/modules/vault/secrets/password', { value: 'x' }, false)).status).toBe(403);
    expect((await e.call('root', 'PUT', '/api/admin/modules/vault/secrets/other', { value: 'x' })).status).toBe(404);
    expect((await e.call('root', 'PUT', '/api/admin/modules/vault/secrets/..%2Fpassword', { value: 'x' })).status).toBe(404);
    expect((await e.call('root', 'PUT', '/api/admin/modules/nope/secrets/password', { value: 'x' })).status).toBe(404);
    expect((await e.call('root', 'PUT', '/api/admin/modules/vault/secrets/password', { value: '' })).status).toBe(422);
    expect((await e.call('root', 'PUT', '/api/admin/modules/vault/secrets/password', { value: 1 })).status).toBe(422);
    expect((await e.call('root', 'PUT', '/api/admin/modules/vault/secrets/password', { value: 'x', extra: 1 })).status).toBe(422);
    const list = await e.call('root', 'GET', '/api/admin/modules');
    expect(list.json()[0]?.hasSecrets).toBe(true);
    expect(list.json()[0]?.hasConfig).toBe(true);
  });

  it('never stores secret-widget fields in module_state.config nor returns them from GET/PUT config', async () => {
    const e = await env();
    const put = await e.call('root', 'PUT', '/api/admin/modules/vault/config', { url: 'http://x', apiKey: SECRET, nested: { token: SECRET } });
    expect(put.status).toBe(200);
    expect(put.body).not.toContain(SECRET);
    const row = e.db.prepare('SELECT config FROM module_state WHERE module_id = ?').pluck().get('vault') as string;
    expect(row).not.toContain(SECRET);
    expect(JSON.parse(row)).toEqual({ url: 'http://x', derived: 0, nested: {} });
    expect((await e.call('root', 'GET', '/api/admin/modules/vault/config')).body).not.toContain(SECRET);
    expect(await e.secrets.get('apiKey')).toBeUndefined(); // config PUT does not write secrets
  });

  it('GET config strips legacy plaintext that is still in the row', async () => {
    const e = await env({ url: 'u', apiKey: SECRET, nested: { token: SECRET } });
    const res = await e.call('root', 'GET', '/api/admin/modules/vault/config');
    expect(res.body).not.toContain(SECRET);
    expect(res.json().url).toBe('u');
  });
});

describe('hidden fields and secrets-only config', () => {
  it('hidden fields keep their stored value when the body omits them', async () => {
    const e = await env({ url: 'u', derived: 7 });
    expect((await e.call('root', 'PUT', '/api/admin/modules/vault/config', { url: 'new' })).status).toBe(200);
    expect(JSON.parse(e.db.prepare('SELECT config FROM module_state WHERE module_id = ?').pluck().get('vault') as string)).toMatchObject({ url: 'new', derived: 7 });
  });
});

describe('startup migration of plaintext config secrets', () => {
  it('moves values into host.secrets, removes them from the row, keeps existing secrets', async () => {
    const e = await env({ url: 'u', apiKey: SECRET, nested: { token: 'tok' } });
    await e.secrets.set('nested.token', 'already');
    await migrateConfigSecrets(e.db, e.modules, silentLogger);
    expect(await e.secrets.get('apiKey')).toBe(SECRET);
    expect(await e.secrets.get('nested.token')).toBe('already');
    const row = e.db.prepare('SELECT config FROM module_state WHERE module_id = ?').pluck().get('vault') as string;
    expect(row).not.toContain(SECRET);
    expect(row).not.toContain('tok');
    expect(JSON.parse(row)).toEqual({ url: 'u', nested: {} });
    await migrateConfigSecrets(e.db, e.modules, silentLogger); // idempotent
    expect(await e.secrets.get('apiKey')).toBe(SECRET);
  });
});

describe('config with only secrets', () => {
  it('hasConfig is false (the secrets panel still shows)', async () => {
    const { hasVisibleConfig } = await import('../../src/core/config-secrets.ts');
    expect(hasVisibleConfig(z.object({ k: z.string().optional().meta({ widget: 'secret' }), lanHosts: z.array(z.string()).default([]) }))).toBe(false);
    expect(hasVisibleConfig(z.object({ k: z.string().optional().meta({ widget: 'secret' }), a: z.string() }))).toBe(true);
  });
  it('a nested group with only secrets/hidden fields is not visible', async () => {
    const { hasVisibleConfig } = await import('../../src/core/config-secrets.ts');
    const sec = () => z.string().optional().meta({ widget: 'secret' });
    expect(hasVisibleConfig(z.object({ g: z.object({ t: sec(), h: z.number().default(0).meta({ hidden: true }) }).default({ h: 0 }) }))).toBe(false);
    expect(hasVisibleConfig(z.object({ g: z.object({ t: sec(), x: z.string() }) }))).toBe(true);
  });
  it('non-string legacy values are moved as JSON text, not dropped', async () => {
    const e = await env({ url: 'u', apiKey: 12345 });
    await migrateConfigSecrets(e.db, e.modules, silentLogger);
    expect(await e.secrets.get('apiKey')).toBe('12345');
    expect(e.db.prepare('SELECT config FROM module_state WHERE module_id = ?').pluck().get('vault')).not.toContain('12345');
  });
});
