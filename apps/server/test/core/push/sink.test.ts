/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access */
import * as webpush from 'web-push';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('web-push', async (importOriginal) => {
  const orig = await importOriginal<typeof import('web-push')>();
  return { ...orig, generateRequestDetails: vi.fn(orig.generateRequestDetails) };
});
const spyDetails = vi.mocked(webpush.generateRequestDetails);
const real = spyDetails.getMockImplementation()!;
import { clock, FCM, MOZ, pushEnv, type PushEnv } from './env.ts';

let env: PushEnv;
afterEach(async () => {
  spyDetails.mockClear();
  spyDetails.mockImplementation(real);
  await env.app.close();
});

const note = (over: object = {}) => ({ level: 'warn' as const, title: 'Disk full', body: 'sda1 is at 95%', userIds: ['alice'], ...over });
const rows = (): any[] => env.db.prepare('SELECT * FROM push_subscriptions ORDER BY created_at, id').all() as any[];

describe('push sink', () => {
  it('delivers a warn notification as an encrypted request through host.http with a pinned host rule', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    env.notifications.notify('core', note({ url: '/p/home', dedupeKey: 'd' }));
    await env.settle();
    expect(env.sent).toHaveLength(1);
    const s = env.sent[0]!;
    expect(s.moduleId).toBe('core-push');
    expect(s.url).toBe(FCM);
    expect(s.manifest.outbound).toEqual([{ kind: 'host', host: 'fcm.googleapis.com' }]);
    expect(s.opts).toMatchObject({ method: 'POST', rule: 'host' });
    const h = s.opts!.headers!;
    expect(String(h['TTL'])).toBe('86400');
    expect(h['Urgency']).toBe('normal');
    expect(h['Authorization']).toMatch(/^vapid /);
    expect(h['Content-Encoding']).toBe('aes128gcm');
    expect(s.opts!.body).toBeInstanceOf(Uint8Array);
    expect(rows()[0].last_ok_at).toBe(clock.now.toISOString());
  });

  it('critical uses urgency high', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    env.notifications.notify('core', note({ level: 'critical' }));
    await env.settle();
    expect(env.sent[0]!.opts!.headers!['Urgency']).toBe('high');
  });

  it('info-level notification not pushed at default minimum', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    env.notifications.notify('core', note({ level: 'info' }));
    await env.settle();
    expect(env.sent).toHaveLength(0);
    env.notifications.notify('core', note({ level: 'warn' }));
    await env.settle();
    expect(env.sent).toHaveLength(1);
  });

  it('the per-user minimum level changes what is pushed', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    await env.call('PUT', '/api/push/settings', 'alice', { minLevel: 'info' });
    env.notifications.notify('core', note({ level: 'info' }));
    await env.settle();
    expect(env.sent).toHaveLength(1);
    await env.call('PUT', '/api/push/settings', 'alice', { minLevel: 'critical' });
    env.notifications.notify('core', note({ level: 'warn' }));
    await env.settle();
    expect(env.sent).toHaveLength(1);
    expect(env.kv.get('min:alice')).toBe('critical');
    expect(env.kv.has('min:bob')).toBe(false);
  });

  it('muted module not pushed', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    await env.notifications.api.setMute('alice', 'core', 'forever');
    env.notifications.notify('core', note({ level: 'critical' }));
    await env.settle();
    expect(env.sent).toHaveLength(0);
    await env.notifications.api.setMute('alice', 'core', null);
    env.notifications.notify('core', note({ level: 'critical' }));
    await env.settle();
    expect(env.sent).toHaveLength(1);
  });

  it('visible live client suppresses push', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    env.visible.add('alice');
    env.notifications.notify('core', note());
    await env.settle();
    expect(env.sent).toHaveLength(0);
    env.visible.delete('alice');
    env.notifications.notify('core', note());
    await env.settle();
    expect(env.sent).toHaveLength(1);
  });

  it('only the notified user gets a push', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    await env.subscribe('bob', MOZ);
    env.notifications.notify('core', note({ userIds: ['bob'] }));
    await env.settle();
    expect(env.sent.map((s) => s.url)).toEqual([MOZ]);
  });

  it('offline flag skips send, does not queue and does not count as a failure', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    env.offline.set('2026-11-12T09:00:00.000Z');
    env.notifications.notify('core', note());
    await env.settle();
    expect(env.sent).toHaveLength(0);
    env.offline.set(null);
    await env.settle();
    expect(env.sent).toHaveLength(0); // nothing was queued
    expect(rows()[0].failures).toBe(0);
  });

  it('410 removes subscription, and so does 404', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    await env.subscribe('alice', MOZ);
    env.respond.fn = (u) => (u === FCM ? 410 : 404);
    env.notifications.notify('core', note());
    await env.settle();
    expect(env.sent).toHaveLength(2);
    expect(rows()).toHaveLength(0);
  });

  it('5xx and 429 count; the fifth consecutive failure deletes; a success resets the counter', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    env.respond.fn = () => 503;
    for (let i = 1; i <= 4; i++) {
      env.notifications.notify('core', note({ title: `n${i}` }));
      await env.settle();
      expect(rows()[0].failures).toBe(i);
    }
    env.respond.fn = () => 201;
    env.notifications.notify('core', note({ title: 'ok' }));
    await env.settle();
    expect(rows()[0].failures).toBe(0);
    env.respond.fn = () => 429;
    for (let i = 0; i < 5; i++) {
      env.notifications.notify('core', note({ title: `m${i}` }));
      await env.settle();
    }
    expect(rows()).toHaveLength(0);
  });

  it('a network error without a response is not a failure', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    env.respond.fn = () => {
      throw new Error('ECONNRESET');
    };
    for (let i = 0; i < 7; i++) {
      env.notifications.notify('core', note({ title: `n${i}` }));
      await env.settle();
    }
    expect(env.sent).toHaveLength(7);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].failures).toBe(0);
  });

  it('a stored endpoint outside the allowlist is removed and never contacted', async () => {
    env = await pushEnv();
    const id = await env.subscribe('alice');
    env.db.prepare('UPDATE push_subscriptions SET endpoint = ? WHERE id = ?').run('https://evil.example/push', id);
    env.notifications.notify('core', note());
    await env.settle();
    expect(env.sent).toHaveLength(0);
    expect(rows()).toHaveLength(0);
  });

  it('payload holds only title, body, url and tag; the tag is the notification id; it stays below 3 KB', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    const spy = spyDetails;
    env.notifications.notify('core', note({ body: 'ä😀'.repeat(2000), url: '/p/x', dedupeKey: 'secret-dedupe' }));
    await env.settle();
    expect(spy).toHaveBeenCalledTimes(1);
    const raw = spy.mock.calls[0]![1] as string;
    const p = JSON.parse(raw) as Record<string, string>;
    expect(Object.keys(p).sort()).toEqual(['body', 'tag', 'title', 'url']);
    expect(p['tag']).toBe((env.db.prepare('SELECT id FROM notifications').get() as any).id);
    expect(p['url']).toBe('/p/x');
    expect(Buffer.byteLength(raw)).toBeLessThan(3072);
    expect(p['body']).not.toContain('�');
    expect(p['body']!.length).toBeGreaterThan(100);
  });

  it('a notification without a url opens the dashboard root', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    const spy = spyDetails;
    env.notifications.notify('core', note());
    await env.settle();
    expect((JSON.parse(spy.mock.calls[0]![1] as string) as { url: string }).url).toBe('/');
  });

  it('delivery never throws into notify, even when the key store fails', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    spyDetails.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(() => env.notifications.notify('core', note())).not.toThrow();
    await env.settle();
    expect(env.sent).toHaveLength(0);
  });

  it('a corrupt VAPID key is a server fault: nothing is sent, nothing is deleted or counted', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    const good = JSON.parse(env.secrets.get('vapid') ?? 'null') as { publicKey: string } | null;
    env.secrets.set('vapid', JSON.stringify({ publicKey: good?.publicKey ?? 'x', privateKey: 'not-a-key' }));
    env.notifications.notify('core', note());
    await env.settle();
    expect(env.sent).toHaveLength(0);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].failures).toBe(0);
  });

  it('a bad base URL falls back to the placeholder subject and devices keep working', async () => {
    env = await pushEnv({ baseUrl: 'https://localhost' });
    await env.subscribe('alice');
    env.notifications.notify('core', note());
    await env.settle();
    expect(env.sent).toHaveLength(1);
    expect(rows()).toHaveLength(1);
  });

  it('a device with unusable keys is removed without affecting the others', async () => {
    env = await pushEnv();
    await env.subscribe('alice');
    env.db.prepare("INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at, failures) VALUES ('bad', 'alice', ?, 'AAAA', 'AAAA', '2026-11-12T10:00:01.000Z', 0)").run(MOZ);
    env.notifications.notify('core', note());
    await env.settle();
    expect(env.sent.map((s) => s.url)).toEqual([FCM]);
    expect(rows().map((r) => String(r.id))).not.toContain('bad');
    expect(rows()).toHaveLength(1);
  });
});
