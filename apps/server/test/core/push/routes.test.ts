/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access */
import { afterEach, describe, expect, it } from 'vitest';
import { isAllowedPushEndpoint } from '../../../src/core/push/subscriptions.ts';
import { randomBytes } from 'node:crypto';
import { FCM, MOZ, keys, pushEnv, subBody, type PushEnv } from './env.ts';

let env: PushEnv;
afterEach(async () => {
  await env?.app.close();
  env = undefined as never;
});
const rows = (): any[] => env.db.prepare('SELECT * FROM push_subscriptions ORDER BY created_at, id').all() as any[];

describe('endpoint allowlist', () => {
  it('accepts the known push services and nothing that merely looks like them', () => {
    const ok = [
      'https://fcm.googleapis.com/fcm/send/x',
      'https://updates.push.services.mozilla.com/wpush/v2/x',
      'https://web.push.apple.com/abc',
      'https://x.push.apple.com/abc',
      'https://wns2-par02p.notify.windows.com/?token=x',
    ];
    for (const u of ok) expect(isAllowedPushEndpoint(u), u).not.toBeNull();
    const bad = [
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://evilpush.apple.com.example.org/x',
      'https://push.apple.com.evil.net/x',
      'https://push.apple.com/x', // the bare domain is not a push host
      'https://evilpush.apple.com/x'.replace('evilpush', 'evil-push').replace('.apple.com', '.apple.com.evil.net'),
      'https://xnotify.windows.com/x',
      'https://notify.windows.com/x',
      'https://fcm.googleapis.com.evil.net/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://evil.example/?h=fcm.googleapis.com',
      'https://127.0.0.1/x',
      'ftp://fcm.googleapis.com/x',
      'not a url',
      '',
    ];
    for (const u of bad) expect(isAllowedPushEndpoint(u), u).toBeNull();
  });
});

describe('push routes', () => {
  it('GET /api/push/key needs a session and returns a stable key; one key pair even for concurrent first calls', async () => {
    env = await pushEnv();
    expect((await env.call('GET', '/api/push/key', null)).status).toBe(401);
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => env.call('GET', '/api/push/key', 'alice')));
    expect(a!.status).toBe(200);
    const key = a!.json.publicKey as string;
    expect(key).toMatch(/^[\w-]{80,100}$/);
    expect(b!.json.publicKey).toBe(key);
    expect(c!.json.publicKey).toBe(key);
    expect((await env.call('GET', '/api/push/key', 'bob')).json.publicKey).toBe(key);
    // the private key sits only in the secrets store
    const stored = JSON.parse(env.secrets.get('vapid')!) as { publicKey: string; privateKey: string };
    expect(stored.publicKey).toBe(key);
    expect(JSON.stringify(a!.json)).not.toContain(stored.privateKey);
  });

  it('subscribe with unknown endpoint host → 422', async () => {
    env = await pushEnv();
    for (const endpoint of ['https://evil.example/x', 'http://fcm.googleapis.com/x', 'https://push.apple.com.evil.net/x']) {
      const r = await env.call('POST', '/api/push/subscribe', 'alice', subBody(endpoint));
      expect(r.status, endpoint).toBe(422);
    }
    expect(rows()).toHaveLength(0);
  });

  it('subscribe needs a session and the CSRF token, and validates keys and field lengths', async () => {
    env = await pushEnv();
    expect((await env.call('POST', '/api/push/subscribe', null, subBody())).status).toBe(401);
    const noCsrf = await env.app.inject({ method: 'POST', url: '/api/push/subscribe', headers: { 'x-test-user': 'alice' }, payload: subBody() });
    expect(noCsrf.statusCode).toBe(403);
    const k = keys();
    expect((await env.call('POST', '/api/push/subscribe', 'alice', { endpoint: FCM, keys: { ...k, auth: 'x' } })).status).toBe(422);
    expect((await env.call('POST', '/api/push/subscribe', 'alice', { endpoint: FCM, keys: { ...k, p256dh: 'AAAA' } })).status).toBe(422);
    expect((await env.call('POST', '/api/push/subscribe', 'alice', { endpoint: FCM + 'a'.repeat(600), keys: k })).status).toBe(422);
    expect((await env.call('POST', '/api/push/subscribe', 'alice', { ...subBody(), ua: 'u'.repeat(500) })).status).toBe(422);
    expect((await env.call('POST', '/api/push/subscribe', 'alice', { ...subBody(), extra: 1 })).status).toBe(422);
    expect(rows()).toHaveLength(0);
  });

  it('subscribe stores the device, the same endpoint again updates it, another user takes it over', async () => {
    env = await pushEnv();
    const body = subBody();
    const first = await env.call('POST', '/api/push/subscribe', 'alice', body);
    expect(first.status).toBe(200);
    const again = await env.call('POST', '/api/push/subscribe', 'alice', body);
    expect(again.json.id).toBe(first.json.id);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ user_id: 'alice', endpoint: FCM, ua: 'Test Browser', failures: 0 });
    // a shared browser after a user switch
    const moved = await env.call('POST', '/api/push/subscribe', 'bob', subBody(FCM));
    expect(rows()).toHaveLength(1);
    expect(rows()[0].user_id).toBe('bob');
    expect(moved.json.id).toBe(first.json.id);
    expect((await env.call('GET', '/api/push/settings', 'alice')).json.devices).toEqual([]);
  });

  it('subscribe rejects a p256dh that is not a point on the curve, and a wrong-length auth (422)', async () => {
    env = await pushEnv();
    const k = keys();
    const offCurve = Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString('base64url');
    expect((await env.call('POST', '/api/push/subscribe', 'alice', { endpoint: FCM, keys: { ...k, p256dh: offCurve } })).status).toBe(422);
    expect((await env.call('POST', '/api/push/subscribe', 'alice', { endpoint: FCM, keys: { ...k, p256dh: randomBytes(65).toString('base64url') } })).status).toBe(422);
    expect(rows()).toHaveLength(0);
  });

  it('at most 20 devices per user', async () => {
    env = await pushEnv();
    for (let i = 0; i < 20; i++) await env.subscribe('alice', `https://fcm.googleapis.com/fcm/send/${i}`);
    const r = await env.call('POST', '/api/push/subscribe', 'alice', subBody('https://fcm.googleapis.com/fcm/send/over'));
    expect(r.status).toBe(409);
    expect(rows()).toHaveLength(20);
    // re-subscribing an existing one is still fine, and bob has his own limit
    expect((await env.call('POST', '/api/push/subscribe', 'alice', subBody('https://fcm.googleapis.com/fcm/send/3'))).status).toBe(200);
    expect((await env.call('POST', '/api/push/subscribe', 'bob', subBody(MOZ))).status).toBe(200);
  });

  it('DELETE /api/push/subscribe removes only the caller own subscription', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    expect((await env.call('DELETE', '/api/push/subscribe', 'bob', { endpoint: FCM })).status).toBe(204);
    expect(rows()).toHaveLength(1);
    expect((await env.call('DELETE', '/api/push/subscribe', 'alice', { endpoint: FCM })).status).toBe(204);
    expect(rows()).toHaveLength(0);
    expect((await env.call('DELETE', '/api/push/subscribe', 'alice', { endpoint: FCM })).status).toBe(204); // idempotent
  });

  it('settings: default minimum is warn; devices never expose the endpoint or keys', async () => {
    env = await pushEnv();
    const id = await env.subscribe('alice');
    await env.subscribe('bob', MOZ);
    const r = await env.call('GET', '/api/push/settings', 'alice');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({
      minLevel: 'warn',
      devices: [{ id, ua: 'Test Browser', createdAt: '2026-11-12T10:00:00.000Z', lastOkAt: null }],
    });
    expect(JSON.stringify(r.json)).not.toMatch(/fcm|p256dh|auth/);
    expect((await env.call('PUT', '/api/push/settings', 'alice', { minLevel: 'nope' })).status).toBe(422);
    expect((await env.call('PUT', '/api/push/settings', 'alice', { minLevel: 'critical' })).status).toBe(204);
    expect((await env.call('GET', '/api/push/settings', 'alice')).json.minLevel).toBe('critical');
    expect((await env.call('GET', '/api/push/settings', 'bob')).json.minLevel).toBe('warn');
    expect((await env.call('GET', '/api/push/settings', null)).status).toBe(401);
  });

  it('DELETE /api/push/devices/:id removes own devices only', async () => {
    env = await pushEnv();
    const a = await env.subscribe('alice');
    expect((await env.call('DELETE', `/api/push/devices/${a}`, 'bob')).status).toBe(404);
    expect(rows()).toHaveLength(1);
    expect((await env.call('DELETE', `/api/push/devices/${a}`, 'alice')).status).toBe(204);
    expect(rows()).toHaveLength(0);
    expect((await env.call('DELETE', `/api/push/devices/${a}`, 'alice')).status).toBe(404);
  });

  it('the VAPID subject is the https base URL, else a mailto placeholder', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    const { subjectFor } = await import('../../../src/core/push/vapid.ts');
    expect(subjectFor('https://dash.example.ts.net')).toBe('https://dash.example.ts.net');
    expect(subjectFor('http://127.0.0.1:8080')).toBe('mailto:admin@localhost');
    for (const bad of ['https://', 'https://localhost', 'https://localhost:8443', 'not a url', 'ftp://x.example', '']) {
      expect(subjectFor(bad), bad).toBe('mailto:admin@localhost');
    }
  });
});
