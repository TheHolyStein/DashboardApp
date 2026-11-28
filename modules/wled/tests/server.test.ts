import { describe, expect, it, vi } from 'vitest';
import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { Snapshot } from '../manifest.js';
import { dir, flaky, posts, respondOk, setup } from './helpers.js';

runServerContractSuite(server, { moduleDir: dir, happyHttp: (h) => respondOk(h) });

const lastSnapshot = (pushed: Array<{ data: unknown }>): Snapshot => pushed.at(-1)!.data as Snapshot;

describe('poll', () => {
  it('pushes boards and group state', async () => {
    const { host, job } = await setup();
    await job('poll');
    const snap = lastSnapshot(host.pushed);
    expect(snap.boards.map((b) => [b.id, b.online, b.on, b.color])).toEqual([
      ['desk', true, true, '#ff8800'],
      ['shelf', true, true, '#ff8800'],
      ['porch', true, true, '#ff8800'],
    ]);
    expect(snap.groups[0]).toEqual({ id: 'living', name: 'Living room', icon: 'wled', boardIds: ['desk', 'shelf'], on: 'all', online: 2, total: 2 });
    expect(host.requests.every((r) => r.opts?.rule === 'lanDevice')).toBe(true);
    await job('poll');
    expect(host.pushed).toHaveLength(1); // unchanged snapshot is not pushed twice
  });

  it('3 failed polls → offline + one device.offline', async () => {
    const { host, job } = await setup();
    const down = flaky(host);
    await job('poll');
    down.add('192.168.1.41');
    await job('poll');
    await job('poll');
    expect(host.published).toEqual([]);
    expect(lastSnapshot(host.pushed).boards[1]?.online).toBe(true); // still shown with its last state
    await job('poll');
    expect(host.published).toEqual([{ name: 'device.offline', payload: { kind: 'wled', id: 'shelf', name: 'Shelf' } }]);
    await job('poll');
    expect(host.published).toHaveLength(1);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ level: 'warn', dedupeKey: 'wled.offline.shelf' });
    const snap = lastSnapshot(host.pushed);
    expect(snap.boards[1]?.online).toBe(false);
    expect(snap.groups[0]).toMatchObject({ on: 'all', online: 1, total: 2 });
  });

  it('recovering board clears offline', async () => {
    const { host, job } = await setup();
    const down = flaky(host);
    down.add('192.168.1.42');
    for (let i = 0; i < 3; i++) await job('poll');
    expect(lastSnapshot(host.pushed).boards[2]?.online).toBe(false);
    expect(lastSnapshot(host.pushed).groups[1]).toMatchObject({ on: 'none', online: 0 });
    down.clear();
    await job('poll');
    expect(lastSnapshot(host.pushed).boards[2]?.online).toBe(true);
    // a second outage is announced again
    down.add('192.168.1.42');
    for (let i = 0; i < 3; i++) await job('presence');
    expect(host.published.map((p) => p.name)).toEqual(['device.offline', 'device.offline']);
  });
});

describe('wled.apply.request', () => {
  const handler = server.on!['wled.apply.request']!;

  it('with preset name applies its state', async () => {
    const { host } = await setup();
    await handler({ target: 'living', preset: 'cozy evening' }, host);
    const sent = posts(host);
    expect(sent.map((p) => p.url).sort()).toEqual(['http://192.168.1.40/json/state', 'http://192.168.1.41/json/state']);
    expect(sent[0]?.body).toEqual({ on: true, bri: 60, seg: [{ id: 0, col: [[255, 136, 0]] }] });
  });

  it('unknown target or preset warns admins and sends nothing', async () => {
    const { host } = await setup();
    await handler({ target: 'garage', on: true }, host);
    await handler({ target: 'all', preset: 'nope' }, host);
    expect(posts(host)).toEqual([]);
    expect(host.notified).toHaveLength(2);
    expect(host.notified[0]).toMatchObject({ level: 'warn', userIds: ['a1'] });
  });

  it('a named effect is looked up per board', async () => {
    const { host } = await setup();
    await handler({ target: 'desk', effect: 'rainbow' }, host);
    expect(posts(host)[0]?.body).toEqual({ seg: [{ id: 0, fx: 8 }] });
  });

  it('flash restores previous state', async () => {
    vi.useFakeTimers();
    try {
      const { host, job } = await setup();
      await job('poll'); // desk: on, bri 128, #ff8800, fx 2
      await handler({ target: 'desk', flash: true }, host);
      expect(posts(host)).toEqual([
        { url: 'http://192.168.1.40/json/state', body: { on: true, bri: 255, seg: [{ id: 0, col: [[255, 255, 255]], fx: 0 }] } },
      ]);
      await vi.advanceTimersByTimeAsync(1999);
      expect(posts(host)).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(posts(host)[1]).toEqual({
        url: 'http://192.168.1.40/json/state',
        body: { on: true, bri: 128, seg: [{ id: 0, col: [[255, 136, 0]], fx: 2 }] },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
