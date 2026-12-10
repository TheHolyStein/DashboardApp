import { describe, expect, it } from 'vitest';
import net from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createWledServer } from '../server/index.js';
import type { Snapshot } from '../manifest.js';
import { flaky, posts, setup } from './helpers.js';

const admin = { id: 'a1', name: 'Admin', role: 'admin' as const };

describe('routes', () => {
  it('GET /state polls once when nothing is known yet', async () => {
    const { router } = await setup();
    const res = await router.call('GET', '/state', { level: 'view' });
    expect(res.status).toBe(200);
    expect((res.body as Snapshot).boards.map((b) => b.online)).toEqual([true, true, true]);
  });

  it('POST /apply sends a patch, reports partial failure and shows the change at once', async () => {
    const { host, router, job } = await setup();
    const down = flaky(host);
    await job('poll');
    down.add('192.168.1.41');
    const res = await router.call('POST', '/apply', { level: 'edit', body: { target: 'living', patch: { on: false } } });
    expect(res.body).toEqual({ ok: ['desk'], failed: ['shelf'] });
    expect(posts(host)[0]?.body).toEqual({ on: false });
    const pushed = host.pushed.at(-1)!.data as Snapshot;
    expect(pushed.boards.map((b) => b.on)).toEqual([false, true, true]);
    expect(pushed.groups[0]?.on).toBe('some');
  });

  it('POST /apply with presetId applies the scene; unknown ids are 404; bad bodies 422', async () => {
    const { host, router } = await setup();
    expect((await router.call('POST', '/apply', { level: 'edit', body: { target: 'desk', presetId: 'off' } })).status).toBe(200);
    expect(posts(host)[0]?.body).toEqual({ on: false });
    expect((await router.call('POST', '/apply', { level: 'edit', body: { target: 'desk', presetId: 'x' } })).status).toBe(404);
    expect((await router.call('POST', '/apply', { level: 'edit', body: { target: 'zzz', patch: { on: true } } })).status).toBe(404);
    expect((await router.call('POST', '/apply', { level: 'edit', body: { target: 'desk' } })).status).toBe(422);
    expect((await router.call('POST', '/apply', { level: 'edit', body: { target: 'desk', patch: { color: 'red' } } })).status).toBe(422);
    expect((await router.call('POST', '/apply', { level: 'view', body: { target: 'desk', patch: { on: true } } })).status).toBe(403);
  });

  it('GET /boards/:id/effects lists effects and palettes without reserved slots; unknown board is 404', async () => {
    const { router } = await setup();
    const res = await router.call('GET', '/boards/desk/effects', { level: 'view' });
    const body = res.body as { effects: Array<{ id: number; name: string }>; palettes: unknown[] };
    expect(body.effects.map((e) => e.name)).not.toContain('RSVD');
    expect(body.effects[7]).toEqual({ id: 8, name: 'Rainbow' });
    expect(body.palettes).toHaveLength(7);
    expect((await router.call('GET', '/boards/nope/effects', { level: 'view' })).status).toBe(404);
  });

  it('effect lists are cached for 24 h', async () => {
    const { host, router } = await setup();
    await router.call('GET', '/boards/desk/effects', { level: 'view' });
    await router.call('GET', '/boards/desk/effects', { level: 'view' });
    expect(host.requests.filter((r) => r.url.endsWith('/json/effects'))).toHaveLength(1);
    host.advance(24 * 3600 * 1000 + 1);
    await router.call('GET', '/boards/desk/effects', { level: 'view' });
    expect(host.requests.filter((r) => r.url.endsWith('/json/effects'))).toHaveLength(2);
  });

  it('GET /boards/:id/presets returns the board presets', async () => {
    const { router } = await setup();
    const res = await router.call('GET', '/boards/desk/presets', { level: 'view' });
    expect(res.body).toEqual([
      { id: 1, name: 'Warm white' },
      { id: 2, name: 'Movie' },
      { id: 4, name: 'Party' },
    ]);
  });
});

describe('GET /presets', () => {
  it('lists the dashboard scenes', async () => {
    const { router } = await setup();
    const res = await router.call('GET', '/presets', { level: 'view' });
    expect((res.body as Array<{ id: string }>).map((p) => p.id)).toEqual(['cozy', 'off']);
  });
});

describe('POST /discover', () => {
  it('non-admin discover → 403', async () => {
    const { router } = await setup();
    const res = await router.call('POST', '/discover', { level: 'edit' });
    expect(res.status).toBe(403);
  });

  it('without the helper socket: no hosts and unavailable', async () => {
    const { router } = await setup(createWledServer({ netscanSocket: '/nonexistent/netscan.sock' }));
    const res = await router.call('POST', '/discover', { level: 'edit', user: admin });
    expect(res.body).toEqual({ hosts: [], unavailable: true });
  });

  it('asks the helper for _wled._tcp and returns its hosts', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'wled-ns-'));
    const sock = path.join(dir, 'netscan.sock');
    let request = '';
    const helper = net.createServer((c) => {
      c.on('data', (d) => {
        request += d.toString();
        c.write(`${JSON.stringify({ hosts: [{ name: 'wled-desk', ip: '192.168.1.40' }] })}\n`);
      });
    });
    await new Promise<void>((r) => helper.listen(sock, r));
    try {
      const { router } = await setup(createWledServer({ netscanSocket: sock }));
      const res = await router.call('POST', '/discover', { level: 'edit', user: admin });
      expect(res.body).toEqual({ hosts: [{ name: 'wled-desk', ip: '192.168.1.40' }], unavailable: false });
      expect(JSON.parse(request.trim())).toEqual({ op: 'mdns', service: '_wled._tcp', timeoutMs: 3000 });
    } finally {
      await new Promise((r) => helper.close(r));
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
