import { describe, expect, it, vi } from 'vitest';
import server from '../../server/index.js';
import { personal } from '../api-helpers.js';
import { davSetup, eventPath, vevent, type Dav } from './helpers.js';
import { seedBigCalendar } from './seed.js';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The longest stretch the event loop was blocked, sampled every 10 ms. */
function heartbeat(): { stop: () => number } {
  let last = performance.now();
  let worst = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    worst = Math.max(worst, now - last - 10);
    last = now;
  }, 10);
  return { stop: () => (clearInterval(timer), worst) };
}

async function bigCalendar(): Promise<{ dav: Dav; cal: string }> {
  const dav = await davSetup();
  const cal = await personal(dav.router, 'u1');
  seedBigCalendar(dav.host.store.db, cal, dav.host.now());
  // A running server has parsed its series already: the 30-second reminders job reads them all.
  await server.jobs!['reminders']!({ host: dav.host, instance: null, signal: new AbortController().signal });
  return { dav, cal };
}

const todoRequests = (dav: Dav): string[] => dav.host.published.filter((p) => p.name === 'todo.create.request').map((p) => (p.payload as { title: string }).title);

describe('writes on a 5000-event calendar (real reconcile)', () => {
  it('a PUT answers under 300 ms, and its derived items still appear', async () => {
    const { dav, cal } = await bigCalendar();
    const t = performance.now();
    const res = await dav.call('u1', 'PUT', eventPath('dani', cal, 'phone-1'), { body: vevent('phone-1', 'Dentist @dani !remind 30m') });
    const took = performance.now() - t;
    expect(res.status).toBe(201);
    expect(took).toBeLessThan(300);
    await vi.waitFor(() => expect(todoRequests(dav)).toContain('Dentist @dani'), { timeout: 15_000 });
    await vi.waitFor(() => expect(dav.host.store.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM m_calendar_reminders WHERE uid = 'phone-1'")?.n).toBe(1), { timeout: 5000 });
  }, 60_000);

  it('10 parallel PUTs answer within about a second, cause at most 2 reconcile runs and never block the loop', async () => {
    const { dav, cal } = await bigCalendar();
    const config = vi.spyOn(dav.host, 'config');
    const beat = heartbeat();
    const started = performance.now();
    const took: number[] = [];
    await Promise.all(
      Array.from({ length: 10 }, async (_, i) => {
        const res = await dav.call('u1', 'PUT', eventPath('dani', cal, `burst-${i}`), { body: vevent(`burst-${i}`, `Burst ${i} @dani`, '20270105T090000Z', '20270105T100000Z') });
        took.push(performance.now() - started);
        expect(res.status).toBe(201);
      }),
    );
    expect(Math.max(...took)).toBeLessThan(1000);

    // A GET while the follow-up work runs must not wait for it.
    let slowest = 0;
    const until = performance.now() + 4000;
    while (performance.now() < until && todoRequests(dav).length < 10) {
      const t = performance.now();
      expect((await dav.call('u1', 'GET', eventPath('dani', cal, 'burst-0'))).status).toBe(200);
      slowest = Math.max(slowest, performance.now() - t);
      await sleep(20);
    }
    await vi.waitFor(() => expect(todoRequests(dav)).toHaveLength(10), { timeout: 15_000 });
    await sleep(1500); // let anything still queued run
    expect(config.mock.calls.length).toBeLessThanOrEqual(2);
    expect(slowest).toBeLessThan(200);
    expect(beat.stop()).toBeLessThan(200);
  }, 90_000);
});

describe('PUT with a UTF-8 BOM', () => {
  it('is accepted and stored exactly as sent', async () => {
    const dav = await davSetup();
    const cal = await personal(dav.router, 'u1');
    const body = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(vevent('bom-1', 'Bom'))]);
    const put = await dav.call('u1', 'PUT', eventPath('dani', cal, 'bom-1'), { body });
    expect(put.status).toBe(201);
    const got = await dav.call('u1', 'GET', eventPath('dani', cal, 'bom-1'));
    expect(Buffer.from(got.body as string, 'utf8').equals(body)).toBe(true);
  });
});

describe('a restart inside the debounce window', () => {
  it('still derives what the unfinished writes asked for', async () => {
    const dav = await davSetup();
    const cal = await personal(dav.router, 'u1');
    const res = await dav.call('u1', 'PUT', eventPath('dani', cal, 'restart-1'), { body: vevent('restart-1', 'Dentist @dani !remind 30m') });
    expect(res.status).toBe(201);
    // the server stops before the 500 ms timer fires, then starts again
    await server.teardown!(dav.host);
    await sleep(700);
    expect(todoRequests(dav)).toEqual([]);
    expect(dav.host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_calendar_reminders')?.n).toBe(0);
    expect(await dav.host.store.get('reconcilePending')).toBe(true);
    await server.setup!(dav.host);
    await vi.waitFor(() => expect(todoRequests(dav)).toContain('Dentist @dani'), { timeout: 3000 });
    await vi.waitFor(() => expect(dav.host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_calendar_reminders')?.n).toBe(1), { timeout: 3000 });
    // and the marker is gone once it ran
    await vi.waitFor(async () => expect(await dav.host.store.get('reconcilePending')).toBeUndefined(), { timeout: 3000 });
  });
});

describe('an unreadable pending marker', () => {
  it('does not stop the module from starting', async () => {
    const dav = await davSetup();
    const spy = vi.spyOn(dav.host.store, 'get').mockRejectedValueOnce(new Error('disk I/O error'));
    try {
      await expect(server.setup!(dav.host)).resolves.toBeUndefined();
      expect(spy).toHaveBeenCalledWith('reconcilePending');
    } finally {
      spy.mockRestore();
      await server.teardown!(dav.host);
    }
  });
});
