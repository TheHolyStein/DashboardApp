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

describe('flash safety', () => {
  const handler = server.on!['wled.apply.request']!;
  const original = { on: true, bri: 128, seg: [{ id: 0, col: [[255, 136, 0]], fx: 2 }] };
  const white = { on: true, bri: 255, seg: [{ id: 0, col: [[255, 255, 255]], fx: 0 }] };

  it('restore fails then recovers: the next good poll puts the board back', async () => {
    vi.useFakeTimers();
    try {
      const { host, job } = await setup();
      const down = flaky(host);
      await handler({ target: 'desk', flash: true }, host);
      down.add('192.168.1.40');
      await vi.advanceTimersByTimeAsync(2000); // restore + its one retry fail
      expect(posts(host).map((p) => p.body)).toEqual([white]);
      await job('poll'); // still down: nothing to restore to yet
      down.clear();
      await job('poll');
      expect(posts(host).map((p) => p.body)).toEqual([white, original]);
      await job('poll');
      expect(posts(host)).toHaveLength(2); // restored once
      expect((host.pushed.at(-1)!.data as Snapshot).boards[0]).toMatchObject({ color: '#ff8800', on: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed restore is retried once at once', async () => {
    vi.useFakeTimers();
    try {
      const { host } = await setup();
      const down = flaky(host);
      await handler({ target: 'desk', flash: true }, host);
      let calls = 0;
      const real = host.http.fetch.bind(host.http);
      host.http.fetch = ((url: string, o?: Parameters<typeof real>[1]) =>
        o?.method === 'POST' && calls++ === 0 ? Promise.reject(new Error('blip')) : real(url, o));
      void down;
      await vi.advanceTimersByTimeAsync(2000);
      expect(posts(host).map((p) => p.body)).toEqual([white, original]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('double flash restores the original state, not white', async () => {
    vi.useFakeTimers();
    try {
      const { host } = await setup();
      await handler({ target: 'desk', flash: true }, host);
      await vi.advanceTimersByTimeAsync(1000);
      await handler({ target: 'desk', flash: true }, host);
      expect(posts(host)).toHaveLength(1); // the second one is ignored
      await vi.advanceTimersByTimeAsync(1000);
      expect(posts(host).map((p) => p.body)).toEqual([white, original]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(posts(host)).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('flash right after another apply restores the real state, not the optimistic one', async () => {
    vi.useFakeTimers();
    try {
      const { host } = await setup();
      await handler({ target: 'desk', color: '#00ff00' }, host); // device (mock) still reports orange
      await handler({ target: 'desk', flash: true }, host);
      await vi.advanceTimersByTimeAsync(2000);
      expect(posts(host).at(-1)?.body).toEqual(original);
    } finally {
      vi.useRealTimers();
    }
  });

  it('no reading of the board → no flash', async () => {
    vi.useFakeTimers();
    try {
      const { host } = await setup();
      const down = flaky(host);
      down.add('192.168.1.40');
      await handler({ target: 'desk', flash: true }, host);
      down.clear();
      await vi.advanceTimersByTimeAsync(5000);
      expect(posts(host)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('teardown inside the window restores the board', async () => {
    vi.useFakeTimers();
    try {
      const { host } = await setup();
      await handler({ target: 'desk', flash: true }, host);
      await vi.advanceTimersByTimeAsync(500);
      const done = server.teardown!(host);
      await vi.advanceTimersByTimeAsync(0);
      await done;
      expect(posts(host).map((p) => p.body)).toEqual([white, original]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(posts(host)).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('minors', () => {
  const handler = server.on!['wled.apply.request']!;

  it('request warnings carry a dedupeKey', async () => {
    const { host } = await setup();
    await handler({ target: 'garage', on: true }, host);
    await handler({ target: 'all', preset: 'nope' }, host);
    expect(host.notified.map((n) => n.dedupeKey)).toEqual(['wled.request.target.garage', 'wled.request.request.all.nope']);
  });

  it('concurrent refreshes share one round of requests', async () => {
    const { host, router } = await setup();
    await Promise.all([router.call('GET', '/state', { level: 'view' }), router.call('GET', '/state', { level: 'view' })]);
    expect(host.requests.filter((r) => r.url.endsWith('/json/state'))).toHaveLength(3);
  });
});


describe('restore (air-wled link)', () => {
  const handler = server.on!['wled.apply.request']!;
  const original = { on: true, bri: 128, seg: [{ id: 0, col: [[255, 136, 0]], fx: 2 }] };

  it('restore puts back the state from before the first colour apply', async () => {
    const { host } = await setup();
    await handler({ target: 'desk', color: '#ffb000' }, host);
    expect(posts(host)).toHaveLength(1);
    expect(posts(host)[0]?.body).toEqual({ seg: [{ id: 0, col: [[255, 176, 0]] }] });
    await handler({ target: 'desk', restore: true }, host);
    expect(posts(host)[1]).toEqual({ url: 'http://192.168.1.40/json/state', body: original });
  });

  it('warn then crit then ok restores the state from before warn, once', async () => {
    const { host } = await setup();
    await handler({ target: 'desk', color: '#ffb000' }, host);
    await handler({ target: 'desk', color: '#ff2000' }, host);
    await handler({ target: 'desk', restore: true }, host);
    expect(posts(host).map((p) => p.body).at(-1)).toEqual(original);
    expect(posts(host)).toHaveLength(3);
    await handler({ target: 'desk', restore: true }, host);
    expect(posts(host)).toHaveLength(3); // nothing remembered any more
  });

  it('restore with nothing remembered does nothing; each board of a group keeps its own memory', async () => {
    const { host } = await setup();
    await handler({ target: 'living', restore: true }, host);
    expect(posts(host)).toEqual([]);
    await handler({ target: 'living', color: '#ff2000' }, host);
    await handler({ target: 'living', restore: true }, host);
    expect(posts(host).filter((p) => JSON.stringify(p.body) === JSON.stringify(original)).map((p) => p.url).sort()).toEqual([
      'http://192.168.1.40/json/state',
      'http://192.168.1.41/json/state',
    ]);
  });
});

describe('restore memory survives a restart', () => {
  const handler = server.on!['wled.apply.request']!;
  const original = { on: true, bri: 128, seg: [{ id: 0, col: [[255, 136, 0]], fx: 2 }] };

  it('a restart between the colour and the restore still puts the lamp back, and the memory is dropped afterwards', async () => {
    const { host } = await setup();
    await handler({ target: 'desk', color: '#ff2000' }, host);
    await server.setup!(host); // restart: in-memory state is gone, the store is not
    await handler({ target: 'desk', restore: true }, host);
    expect(posts(host).at(-1)).toEqual({ url: 'http://192.168.1.40/json/state', body: original });
    expect(await host.store.get('beforeColor')).toBeUndefined();
    await server.setup!(host);
    await handler({ target: 'desk', restore: true }, host);
    expect(posts(host)).toHaveLength(2); // nothing remembered any more
  });

  it('the first colour state wins across a restart too', async () => {
    const { host } = await setup();
    await handler({ target: 'desk', color: '#ffb000' }, host);
    await server.setup!(host);
    await handler({ target: 'desk', color: '#ff2000' }, host);
    await handler({ target: 'desk', restore: true }, host);
    expect(posts(host).at(-1)?.body).toEqual(original);
  });
});
