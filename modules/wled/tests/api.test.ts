import { describe, expect, it } from 'vitest';
import { createMockHost, loadFixture } from '@dash/module-kit/testing';
import manifest, { config as configSchema } from '../manifest.js';
import { apply, mapBoard, toWledState } from '../server/wled-api.js';

const dir = import.meta.dirname + '/..';
const config = configSchema.parse({
  boards: [
    { id: 'desk', name: 'Desk', host: '192.168.1.40' },
    { id: 'shelf', name: 'Shelf', host: '192.168.1.41' },
    { id: 'porch', name: 'Porch', host: '192.168.1.42' },
  ],
  groups: [{ id: 'living', name: 'Living room', boardIds: ['desk', 'shelf'] }],
});

describe('wled api', () => {
  it('maps json-state fixture to BoardState', () => {
    const state = loadFixture<never>(dir, 'json-state');
    const info = loadFixture<never>(dir, 'json-info');
    const effects = loadFixture<string[]>(dir, 'json-effects');
    expect(mapBoard(config.boards[0]!, state, info, effects)).toEqual({
      id: 'desk',
      name: 'Desk',
      icon: 'wled',
      online: true,
      on: true,
      bri: 128,
      color: '#ff8800',
      fx: 2,
      fxName: 'Breathe',
      version: '0.14.4',
    });
  });

  it('toWledState converts #ff8800 to seg col [[255,136,0]]', () => {
    expect(toWledState({ color: '#ff8800' })).toEqual({ seg: [{ id: 0, col: [[255, 136, 0]] }] });
    expect(toWledState({ on: true, bri: 300, fx: 3, ps: 2 })).toEqual({ on: true, bri: 255, ps: 2, seg: [{ id: 0, fx: 3 }] });
    expect(toWledState({})).toEqual({});
  });

  it('apply to group hits each member, reports partial failure', async () => {
    const host = createMockHost(manifest);
    host.setConfig(config);
    host.respond('192.168.1.40/json/state', { data: { success: true } });
    host.respond('192.168.1.41/json/state', new Error('ECONNRESET'));
    const res = await apply(host, 'living', { on: true });
    expect(res).toEqual({ ok: ['desk'], failed: ['shelf'] });
    const posts = host.requests.filter((r) => r.opts?.method === 'POST');
    expect(posts.map((r) => r.url).sort()).toEqual(['http://192.168.1.40/json/state', 'http://192.168.1.41/json/state']);
    expect(posts[0]?.opts).toMatchObject({ rule: 'lanDevice', timeoutMs: 2000, body: JSON.stringify({ on: true }) });
  });

  it('apply with an unknown target throws not_found and sends nothing', async () => {
    const host = createMockHost(manifest);
    host.setConfig(config);
    await expect(apply(host, 'nope', { on: true })).rejects.toMatchObject({ code: 'not_found' });
    expect(host.requests).toEqual([]);
  });

  it('config derives lanHosts from the board hosts and rejects duplicate ids', () => {
    expect(config.lanHosts).toEqual(['192.168.1.40', '192.168.1.41', '192.168.1.42']);
    expect(configSchema.safeParse({ boards: [{ id: 'a', name: 'A', host: 'x.local' }], groups: [{ id: 'a', name: 'G' }] }).success).toBe(false);
    expect(configSchema.safeParse({ boards: [{ id: 'a', name: 'A', host: 'http://x' }] }).success).toBe(false);
  });
});
