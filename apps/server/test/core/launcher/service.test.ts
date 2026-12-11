/* eslint-disable @typescript-eslint/unbound-method -- asserting on vi.fn mocks */
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashError } from '@dash/contract';
import { errorHandler } from '../../../src/core/errors.ts';
import type { SessionUser } from '../../../src/seams.ts';
import type { LauncherConfig, ServiceApp } from '../../../src/core/launcher/config.ts';
import { createLauncher, createSystemctl, type Systemctl, type UnitState } from '../../../src/core/launcher/service.ts';
import { appsPortFrom } from '../../../src/core/launcher/config.ts';
import { registerLauncherRoutes } from '../../../src/core/launcher/routes.ts';
import { testAuth } from '../helpers.ts';

const admin: SessionUser = { id: 'admin', name: 'Admin', handle: 'admin', role: 'admin' };
const alice: SessionUser = { id: 'alice', name: 'Alice', handle: 'alice', role: 'member' };
const bob: SessionUser = { id: 'bob', name: 'Bob', handle: 'bob', role: 'member' };

const app = (id: string, over: Partial<ServiceApp> = {}): ServiceApp => ({
  id,
  name: `App ${id}`,
  icon: 'launch',
  port: 3000,
  health: '/',
  startTimeoutSec: 30,
  minimalMode: true,
  allowedUsers: ['alice'],
  ...over,
});

function setup(apps: ServiceApp[] = [app('skills')], unitState: UnitState = 'inactive') {
  let clock = Date.parse('2026-12-10T10:00:00Z');
  const units = new Map<string, UnitState>();
  const calls: string[] = [];
  const systemctl: Systemctl = {
    start: vi.fn((u: string) => {
      calls.push(`start ${u}`);
      units.set(u, 'active');
      return Promise.resolve();
    }),
    stop: vi.fn((u: string) => {
      calls.push(`stop ${u}`);
      units.set(u, 'inactive');
      return Promise.resolve();
    }),
    isActive: vi.fn((u: string) => Promise.resolve(units.get(u) ?? unitState)),
  };
  const probeResult = { value: false };
  const probe = vi.fn(() => Promise.resolve(probeResult.value));
  const minimal: boolean[] = [];
  const scheduler = { setMinimal: vi.fn((on: boolean) => void minimal.push(on)) };
  const audits: Array<{ userId: string | null; action: string; detail?: object }> = [];
  const notes: Array<{ userIds: string[]; title: string }> = [];
  const revs: number[] = [];
  const config: LauncherConfig = { apps };
  const launcher = createLauncher({
    config,
    systemctl,
    probe,
    scheduler,
    audit: (e) => void audits.push(e),
    now: () => new Date(clock),
    notify: (userIds, n) => void notes.push({ userIds, title: n.title }),
    publish: (rev) => void revs.push(rev),
    users: () => [admin, alice, bob],
    logger: { info() {}, warn() {}, error() {} },
  });
  return {
    launcher, systemctl, probe, probeResult, minimal, scheduler, audits, notes, revs, units, calls, config,
    tick: async (ms: number) => {
      clock += ms;
      await vi.advanceTimersByTimeAsync(ms);
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const stateOf = (l: ReturnType<typeof setup>['launcher'], u: SessionUser, id = 'skills'): string | undefined =>
  l.list(u).find((a) => a.id === id)?.state;

describe('launcher service', () => {
  it('unknown id → 404 and systemctl never called', async () => {
    const t = setup();
    await expect(t.launcher.start('nope', admin)).rejects.toMatchObject({ code: 'not_found' });
    await expect(t.launcher.stop('../etc', admin)).rejects.toMatchObject({ code: 'not_found' });
    expect(t.systemctl.start).not.toHaveBeenCalled();
    expect(t.systemctl.stop).not.toHaveBeenCalled();
  });

  it('start reaches running when probe succeeds', async () => {
    const t = setup();
    await t.launcher.start('skills', alice);
    expect(stateOf(t.launcher, alice)).toBe('starting');
    expect(t.minimal).toEqual([true]);
    expect(t.calls).toEqual(['start dashboard-app-skills.service']);
    await t.tick(3000);
    expect(stateOf(t.launcher, alice)).toBe('starting');
    t.probeResult.value = true;
    await t.tick(1000);
    expect(stateOf(t.launcher, alice)).toBe('running');
    expect(t.audits.map((a) => a.action)).toEqual(['launcher.start']);
    expect(t.revs.length).toBeGreaterThanOrEqual(2);
    t.launcher.close();
  });

  it('a double start does not start two polls', async () => {
    const t = setup();
    await Promise.all([t.launcher.start('skills', alice), t.launcher.start('skills', alice)]);
    await t.launcher.start('skills', alice);
    expect(t.systemctl.start).toHaveBeenCalledTimes(1);
    await t.tick(1000);
    expect(t.probe).toHaveBeenCalledTimes(1);
    t.launcher.close();
  });

  it('timeout → failed, unit stopped, minimal mode restored, user notified', async () => {
    const t = setup();
    await t.launcher.start('skills', alice);
    await t.tick(31_000);
    expect(stateOf(t.launcher, alice)).toBe('failed');
    expect(t.calls).toContain('stop dashboard-app-skills.service');
    expect(t.minimal).toEqual([true, false]);
    expect(t.notes).toHaveLength(1);
    expect(t.notes[0]?.userIds).toEqual(['alice']);
    expect(t.launcher.list(alice)[0]).toMatchObject({ state: 'failed', error: 'timeout' });
    // retry works
    t.probeResult.value = true;
    await t.launcher.start('skills', alice);
    await t.tick(1000);
    expect(stateOf(t.launcher, alice)).toBe('running');
    t.launcher.close();
  });

  it('a failing systemctl start ends in failed', async () => {
    const t = setup();
    (t.systemctl.start as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('boom'));
    await t.launcher.start('skills', alice);
    expect(t.launcher.list(alice)[0]).toMatchObject({ state: 'failed', error: 'start-failed' });
    expect(t.minimal).toEqual([true, false]);
  });

  it('minimal mode stays on while a second minimal app is running', async () => {
    const t = setup([app('one', { port: 3000 }), app('two', { port: 3001 })]);
    t.probeResult.value = true;
    await t.launcher.start('one', alice);
    await t.launcher.start('two', alice);
    await t.tick(1000);
    expect(stateOf(t.launcher, alice, 'one')).toBe('running');
    expect(stateOf(t.launcher, alice, 'two')).toBe('running');
    await t.launcher.stop('one', alice);
    expect(stateOf(t.launcher, alice, 'one')).toBe('stopped');
    expect(t.minimal.at(-1)).toBe(true);
    await t.launcher.stop('two', alice);
    expect(t.minimal.at(-1)).toBe(false);
    expect(t.audits.map((a) => a.action)).toEqual(['launcher.start', 'launcher.start', 'launcher.stop', 'launcher.stop']);
  });

  it('an app without minimalMode never touches the scheduler', async () => {
    const t = setup([app('plain', { minimalMode: false })]);
    t.probeResult.value = true;
    await t.launcher.start('plain', alice);
    await t.tick(1000);
    await t.launcher.stop('plain', alice);
    expect(t.scheduler.setMinimal).not.toHaveBeenCalledWith(true);
  });

  it('non-allowed member → 403, and the app is not listed for them', async () => {
    const t = setup();
    await expect(t.launcher.start('skills', bob)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(t.launcher.stop('skills', bob)).rejects.toMatchObject({ code: 'forbidden' });
    expect(t.launcher.list(bob)).toEqual([]);
    expect(t.launcher.list(alice)).toHaveLength(1);
    expect(t.launcher.list(admin)).toHaveLength(1);
    expect(t.systemctl.start).not.toHaveBeenCalled();
    expect(() => t.launcher.access('skills', bob)).toThrow(DashError);
    expect(() => t.launcher.access('skills', alice)).not.toThrow();
  });

  it('empty allowedUsers means admins only; names match handle or name, case-insensitively', () => {
    const t = setup([app('a1', { allowedUsers: [] }), app('a2', { port: 3001, allowedUsers: ['ALICE'] }), app('a3', { port: 3002, allowedUsers: ['Bob'] })]);
    expect(t.launcher.list(alice).map((a) => a.id)).toEqual(['a2']);
    expect(t.launcher.list(bob).map((a) => a.id)).toEqual(['a3']);
    expect(t.launcher.list(admin).map((a) => a.id)).toEqual(['a1', 'a2', 'a3']);
  });

  it('unit dying externally is noticed and minimal mode restored', async () => {
    const t = setup();
    t.probeResult.value = true;
    await t.launcher.start('skills', alice);
    await t.tick(1000);
    expect(stateOf(t.launcher, alice)).toBe('running');
    t.units.set('dashboard-app-skills.service', 'failed');
    await t.tick(15_000);
    expect(t.launcher.list(alice)[0]).toMatchObject({ state: 'failed', error: 'died' });
    expect(t.minimal.at(-1)).toBe(false);
    expect(t.notes.length).toBeGreaterThan(0);
    // the 15 s check stops running once nothing is starting or running
    const before = (t.systemctl.isActive as ReturnType<typeof vi.fn>).mock.calls.length;
    await t.tick(60_000);
    expect((t.systemctl.isActive as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before);
    t.launcher.close();
  });

  it('stop while starting cancels the poll', async () => {
    const t = setup();
    await t.launcher.start('skills', alice);
    await t.launcher.stop('skills', alice);
    expect(stateOf(t.launcher, alice)).toBe('stopped');
    const probes = t.probe.mock.calls.length;
    t.probeResult.value = true;
    await t.tick(5000);
    expect(t.probe.mock.calls.length).toBe(probes);
    expect(stateOf(t.launcher, alice)).toBe('stopped');
  });

  it('adopts units that are already active only after a health probe, including minimal mode; close() clears timers', async () => {
    const t = setup([app('skills')], 'active');
    t.probeResult.value = true;
    await t.launcher.adopt();
    expect(t.probe).toHaveBeenCalledTimes(1);
    expect(stateOf(t.launcher, alice)).toBe('running');
    expect(t.minimal).toEqual([true]);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    t.launcher.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an active unit that does not answer is adopted as starting and then polled', async () => {
    const t = setup([app('skills')], 'active');
    await t.launcher.adopt();
    expect(stateOf(t.launcher, alice)).toBe('starting');
    expect(t.minimal).toEqual([true]);
    t.probeResult.value = true;
    await t.tick(1000);
    expect(stateOf(t.launcher, alice)).toBe('running');
    t.launcher.close();
  });

  it('stop-failed keeps minimal mode and the watch until the unit is confirmed inactive', async () => {
    const t = setup();
    t.probeResult.value = true;
    await t.launcher.start('skills', alice);
    await t.tick(1000);
    (t.systemctl.stop as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('timeout'));
    await t.launcher.stop('skills', alice);
    expect(t.launcher.list(alice)[0]).toMatchObject({ state: 'failed', error: 'stop-failed', unitMayRun: true });
    expect(t.minimal.at(-1)).toBe(true);
    await t.tick(15_000); // still active: nothing changes, the watch goes on
    expect(t.minimal.at(-1)).toBe(true);
    t.units.set('dashboard-app-skills.service', 'inactive');
    await t.tick(15_000);
    expect(t.minimal.at(-1)).toBe(false);
    const before = (t.systemctl.isActive as ReturnType<typeof vi.fn>).mock.calls.length;
    await t.tick(60_000);
    expect((t.systemctl.isActive as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before);
    t.launcher.close();
  });

  it('an adopted unit whose probe keeps failing is never stopped by the start timeout', async () => {
    const t = setup([app('skills')], 'active');
    await t.launcher.adopt();
    await t.tick(200_000);
    expect(stateOf(t.launcher, alice)).toBe('starting');
    expect(t.systemctl.stop).not.toHaveBeenCalled();
    expect(t.minimal.at(-1)).toBe(true);
    t.probeResult.value = true;
    await t.tick(15_000);
    expect(stateOf(t.launcher, alice)).toBe('running');
    t.launcher.close();
  });

  it('an adopted unit that still fails its probe after the start timeout is probed every 15 s, not every second', async () => {
    const t = setup([app('skills')], 'active');
    await t.launcher.adopt();
    await t.tick(31_000); // past startTimeoutSec (30): the 1 s polling phase is over
    t.probe.mockClear();
    await t.tick(60_000);
    expect(t.probe.mock.calls.length).toBeLessThanOrEqual(5);
    expect(t.probe.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(stateOf(t.launcher, alice)).toBe('starting');
    t.launcher.close();
  });

  it('adopts an activating unit as starting', async () => {
    const t = setup([app('skills')], 'activating');
    t.probeResult.value = true;
    await t.launcher.adopt();
    expect(stateOf(t.launcher, alice)).toBe('starting');
    await t.tick(1000);
    expect(stateOf(t.launcher, alice)).toBe('running');
    t.launcher.close();
  });
});

describe('systemctl runner', () => {
  it('systemctl invoked with execFile args, id not interpolated into a shell', async () => {
    const calls: Array<{ file: string; args: readonly string[]; opts: Record<string, unknown> }> = [];
    const exec = ((file: string, args: readonly string[], opts: Record<string, unknown>, cb: (e: Error | null, out: { stdout: string }) => void) => {
      calls.push({ file, args, opts });
      cb(null, { stdout: 'active\n' });
    }) as never;
    const sc = createSystemctl(new Set(['skills']), exec);
    await sc.start('dashboard-app-skills.service');
    await sc.stop('dashboard-app-skills.service');
    await expect(sc.isActive('dashboard-app-skills.service')).resolves.toBe('active');
    expect(calls.map((c) => [c.file, ...c.args])).toEqual([
      ['/usr/bin/systemctl', '--no-ask-password', 'start', 'dashboard-app-skills.service'],
      ['/usr/bin/systemctl', '--no-ask-password', 'stop', 'dashboard-app-skills.service'],
      ['/usr/bin/systemctl', '--no-ask-password', 'is-active', 'dashboard-app-skills.service'],
    ]);
    for (const c of calls) {
      expect(c.opts.shell).toBeUndefined();
      expect(c.opts.timeout).toBeGreaterThan(0);
    }
    // anything that is not a unit of a configured app is refused before exec
    await expect(sc.start('dashboard-app-skills.service; rm -rf /')).rejects.toThrow();
    await expect(sc.start('dashboard-app-other.service')).rejects.toThrow();
    await expect(sc.start('ssh.service')).rejects.toThrow();
    expect(calls).toHaveLength(3);
  });

  it('is-active maps a non-zero exit with its stdout', async () => {
    const exec = ((_f: string, _a: string[], _o: unknown, cb: (e: Error | null, out?: unknown) => void) => {
      const err = Object.assign(new Error('exit 3'), { code: 3, stdout: 'inactive\n' });
      cb(err);
    }) as never;
    const sc = createSystemctl(new Set(['skills']), exec);
    await expect(sc.isActive('dashboard-app-skills.service')).resolves.toBe('inactive');
  });
});

describe('launcher routes', () => {
  let server: FastifyInstance;
  afterEach(async () => {
    vi.useRealTimers();
    await server.close();
  });

  async function boot() {
    vi.useRealTimers();
    const t = setup();
    const auth = testAuth({ users: { admin, alice, bob } });
    server = Fastify();
    server.setErrorHandler(errorHandler);
    await server.register(auth.plugin);
    registerLauncherRoutes(server, { auth, launcher: t.launcher });
    await server.ready();
    return t;
  }
  const h = (u: string, csrf = true): Record<string, string> => ({ 'x-test-user': u, ...(csrf ? { 'x-csrf': `csrf-${u}` } : {}) });

  it('GET /api/launcher needs a session and lists only own apps', async () => {
    await boot();
    expect((await server.inject({ url: '/api/launcher' })).statusCode).toBe(401);
    const a = await server.inject({ url: '/api/launcher', headers: h('alice') });
    expect(a.json()).toMatchObject({ apps: [{ id: 'skills', state: 'stopped' }] });
    const b = await server.inject({ url: '/api/launcher', headers: h('bob') });
    expect(b.json()).toEqual({ apps: [], appsPort: 8443 });
  });

  it('appsPortFrom: default 8443, DASH_APPS_PORT when valid, never the dashboard ports', () => {
    expect(appsPortFrom({})).toBe(8443);
    expect(appsPortFrom({ DASH_APPS_PORT: '9443' })).toBe(9443);
    for (const bad of ['0', '443', '8787', '70000', 'x', '1e3', '-1']) expect(appsPortFrom({ DASH_APPS_PORT: bad })).toBe(8443);
  });

  it('access: 401 without session, 204 allowed, 403 not allowed, 404 unknown', async () => {
    await boot();
    expect((await server.inject({ url: '/api/launcher/skills/access' })).statusCode).toBe(401);
    expect((await server.inject({ url: '/api/launcher/skills/access', headers: h('alice') })).statusCode).toBe(204);
    expect((await server.inject({ url: '/api/launcher/skills/access', headers: h('bob') })).statusCode).toBe(403);
    expect((await server.inject({ url: '/api/launcher/nope/access', headers: h('admin') })).statusCode).toBe(404);
  });

  it('start/stop need csrf and permission', async () => {
    const t = await boot();
    const url = '/api/launcher/skills/start';
    expect((await server.inject({ method: 'POST', url, headers: h('alice', false) })).statusCode).toBe(403);
    expect((await server.inject({ method: 'POST', url, headers: h('bob') })).statusCode).toBe(403);
    expect((await server.inject({ method: 'POST', url: '/api/launcher/nope/start', headers: h('alice') })).statusCode).toBe(404);
    expect(t.systemctl.start).not.toHaveBeenCalled();
    expect((await server.inject({ method: 'POST', url, headers: h('alice') })).statusCode).toBe(204);
    expect(t.systemctl.start).toHaveBeenCalledTimes(1);
    expect((await server.inject({ method: 'POST', url: '/api/launcher/skills/stop', headers: h('alice') })).statusCode).toBe(202);
    expect((await server.inject({ method: 'POST', url: '/api/launcher/nope/stop', headers: h('alice') })).statusCode).toBe(404);
    expect((await server.inject({ method: 'POST', url: '/api/launcher/skills/stop', headers: h('bob') })).statusCode).toBe(403);
    t.launcher.close();
  });
});

describe('loopback probe', () => {
  it('treats status < 500 as up, does not follow redirects, and a closed port as down', async () => {
    vi.useRealTimers();
    const { createServer } = await import('node:http');
    const { probeLoopback } = await import('../../../src/core/launcher/index.ts');
    const srv = createServer((req, res) => {
      if (req.url === '/redir') res.writeHead(302, { location: 'http://127.0.0.1:1/' }).end();
      else if (req.url === '/err') res.writeHead(503).end();
      else res.writeHead(404).end();
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as { port: number }).port;
    try {
      expect(await probeLoopback(port, '/')).toBe(true);
      expect(await probeLoopback(port, '/redir')).toBe(true);
      expect(await probeLoopback(port, '/err')).toBe(false);
    } finally {
      await new Promise((r) => srv.close(r));
    }
    expect(await probeLoopback(port, '/')).toBe(false);
  });
});
