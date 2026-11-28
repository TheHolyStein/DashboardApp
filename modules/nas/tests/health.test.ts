import { describe, expect, it } from 'vitest';
import { createMockRouter, loadFixture } from '@dash/module-kit/testing';
import type { Config } from '../manifest.js';
import type { NasReading, SetupHint } from '../server/adapter.js';
import { overall } from '../server/health.js';
import server from '../server/index.js';
import { dir, nasConfig, PASSWORD, setup } from './helpers.js';

const vol = (status: NasReading['volumes'][number]['status']): NasReading['volumes'][number] => ({
  id: 'v1', name: 'Volume 1', status, usedBytes: 1, totalBytes: 2, raid: 'raid_1',
});
const disk = (status: NasReading['disks'][number]['status']): NasReading['disks'][number] => ({
  id: 'd1', name: 'Drive 1', model: 'X', status, smart: 'normal', tempC: 30, badSectors: 0,
});
const reading = (volumes: NasReading['volumes'], disks: NasReading['disks']): NasReading => ({
  model: 'M', dsmVersion: 'v', uptimeSec: 1, tempC: 30, volumes, disks,
});

describe('overall', () => {
  it('overall rules for each combination', () => {
    expect(overall(reading([vol('normal')], [disk('normal')])).status).toBe('ok');
    expect(overall(reading([vol('unknown')], [disk('unknown')])).status).toBe('ok');
    expect(overall(reading([vol('degraded')], [disk('normal')])).status).toBe('degraded');
    expect(overall(reading([vol('normal')], [disk('warning')])).status).toBe('degraded');
    expect(overall(reading([vol('normal')], [disk('failing')])).status).toBe('degraded');
    expect(overall(reading([vol('crashed')], [disk('normal')])).status).toBe('failed');
    expect(overall(reading([vol('normal')], [disk('failed')])).status).toBe('failed');
    expect(overall(reading([vol('degraded')], [disk('failed')])).status).toBe('failed');
    expect(overall(reading([vol('crashed')], [disk('warning')])).status).toBe('failed');
  });

  it('detail names what is wrong', () => {
    expect(overall(reading([vol('normal')], [disk('normal')])).detail).toBe('All volumes and disks are healthy');
    expect(overall(reading([vol('crashed')], [disk('failed')])).detail).toBe('Volume 1 crashed; Drive 1 failed');
    expect(overall(reading([vol('degraded')], [disk('warning')])).detail).toBe('Volume 1 degraded; Drive 1 warning');
  });
});

describe('health job', () => {
  it('pushes a snapshot without credentials', async () => {
    const { host, job, logs } = await setup();
    await job('health');
    const snap = host.pushed.at(-1)?.data as Record<string, unknown>;
    expect(snap).toMatchObject({ online: true, status: 'degraded', tempC: 47, freeBytes: 1915000000000, usedPct: 50 });
    expect(snap['disks']).toEqual([{ name: 'Drive 1', status: 'normal' }, { name: 'Drive 2', status: 'warning' }]);
    expect(JSON.stringify([host.pushed, host.published, host.notified, logs])).not.toContain(PASSWORD);
  });

  it('status change publishes once, unchanged publishes nothing', async () => {
    const { host, job } = await setup();
    await job('health');
    expect(host.published.filter((p) => p.name === 'nas.health.changed')).toEqual([
      { name: 'nas.health.changed', payload: { status: 'degraded', detail: 'Drive 2 warning' } },
    ]);
    expect(host.notified).toEqual([
      expect.objectContaining({ level: 'warn', dedupeKey: 'nas-health' }),
    ]);
    await job('health');
    await job('health');
    expect(host.published.filter((p) => p.name === 'nas.health.changed')).toHaveLength(1);
    expect(host.notified).toHaveLength(1);
  });

  it('a failed disk is critical and recovery notifies once', async () => {
    const storage = loadFixture<{ data: { disks: Array<{ status: string }> } }>(dir, 'dsm-storage');
    const { host, job } = await setup({ storage });
    storage.data.disks[1]!.status = 'crashed';
    await job('health');
    expect(host.notified.at(-1)).toMatchObject({ level: 'critical', dedupeKey: 'nas-health' });
    storage.data.disks[1]!.status = 'normal';
    (storage.data.disks[1] as Record<string, unknown>)['smart_status'] = 'normal';
    await job('health');
    expect(host.published.filter((p) => p.name === 'nas.health.changed').map((p) => (p.payload as { status: string }).status)).toEqual(['failed', 'ok']);
  });

  it('failing disk creates todo request with stable sourceKey', async () => {
    const storage = loadFixture<{ data: { disks: Array<Record<string, unknown>> } }>(dir, 'dsm-storage');
    storage.data.disks[1]!['status'] = 'failing';
    const { host, job } = await setup({ storage });
    await job('health');
    await job('health');
    const todos = host.published.filter((p) => p.name === 'todo.create.request');
    expect(todos).toEqual([
      {
        name: 'todo.create.request',
        payload: {
          sourceKey: 'nas:disk:sata2:replace',
          list: 'deadline',
          title: 'Replace NAS disk Drive 2',
          due: null,
          assigneeId: null,
          icon: null,
          url: null,
          ownerId: null,
        },
      },
    ]);
  });

  it('no todo request when createTodoOnFailure is off', async () => {
    const storage = loadFixture<{ data: { disks: Array<Record<string, unknown>> } }>(dir, 'dsm-storage');
    storage.data.disks[1]!['status'] = 'failing';
    const { host, job } = await setup({ storage, config: { createTodoOnFailure: false } });
    await job('health');
    expect(host.published.filter((p) => p.name === 'todo.create.request')).toHaveLength(0);
  });

  it('unreachable 3 times goes offline and publishes device.offline once', async () => {
    const { host, job } = await setup({ respond: false });
    host.respond(/.*/, new Error('ECONNREFUSED'));
    for (let i = 0; i < 2; i++) await job('health').catch(() => undefined);
    expect((host.pushed.at(-1)?.data as { online?: boolean } | undefined)?.online).not.toBe(false);
    for (let i = 0; i < 3; i++) await job('health').catch(() => undefined);
    expect(host.pushed.at(-1)?.data).toMatchObject({ online: false });
    expect(host.published.filter((p) => p.name === 'device.offline')).toEqual([
      { name: 'device.offline', payload: { kind: 'nas', id: 'nas', name: 'NAS' } },
    ]);
  });

  it('missing config → needsSetup', async () => {
    const cases: Array<[Partial<Config>, string | null | undefined, SetupHint]> = [
      [{ lanHosts: [] }, undefined, 'host'],
      [{ account: '' }, undefined, 'account'],
      [{}, null, 'password'],
      [{ allowSelfSigned: true }, undefined, 'selfSigned'],
      [{ adapter: 'snmp' }, undefined, 'snmpPending'],
    ];
    for (const [cfg, password, hint] of cases) {
      const { host, job } = await setup({ config: cfg, password });
      await job('health');
      expect(host.pushed.at(-1)?.data).toEqual({ needsSetup: true, hint });
      expect(host.requests).toHaveLength(0);
    }
  });

  it('password never appears in snapshot, detail, or logs', async () => {
    // Successful read: everything the module exposes or records.
    const ok = await setup();
    await ok.job('health');
    await ok.job('usage');
    const router = createMockRouter(server, ok.host);
    const detail = await router.call('GET', '/detail', { level: 'view' });
    expect(detail.status).toBe(200);
    const hist = await router.call('GET', '/history', { level: 'view', query: { series: 'used:volume_1' } });
    expect(hist.status).toBe(200);
    const everything = JSON.stringify([
      ok.host.pushed, detail.body, hist.body, ok.host.published, ok.host.notified, ok.logs,
      ok.host.requests.map((r) => [r.url, r.opts?.headers]),
    ]);
    expect(everything).not.toContain(PASSWORD);
    // The password is only ever sent as the login form field.
    const withPw = ok.host.requests.filter((r) => typeof r.opts?.body === 'string' && r.opts.body.includes(PASSWORD));
    expect(withPw.filter((r) => r.url.includes('auth.cgi')).length).toBeGreaterThanOrEqual(1);
    expect(withPw.filter((r) => !r.url.includes('auth.cgi'))).toHaveLength(0);

    // Failing read.
    const bad = await setup({ storage: { success: false, error: { code: 105 } } });
    await bad.job('health').catch(() => undefined);
    await bad.job('usage').catch(() => undefined);
    expect(JSON.stringify([bad.host.pushed, bad.host.published, bad.host.notified, bad.logs, bad.host.requests.map((r) => r.url)])).not.toContain(PASSWORD);
  });

  it('history rejects from after to', async () => {
    const { host } = await setup();
    const router = createMockRouter(server, host);
    expect((await router.call('GET', '/history', { level: 'view', query: { series: 'x', from: 10, to: 5 } })).status).toBe(422);
    expect((await router.call('GET', '/history', { level: 'view', query: { series: 'x'.repeat(65) } })).status).toBe(422);
  });

  it('a changed address or account starts a fresh session; an unchanged config reuses it', async () => {
    const { host, job, calls } = await setup();
    await job('health');
    await job('health');
    expect(calls.login).toBe(1);
    let expected = 1;
    for (const change of [{ account: 'other' }, { lanHosts: ['192.168.1.21'] }, { port: 5555 }, { https: false }]) {
      host.setConfig(nasConfig(change));
      await job('health');
      await job('health');
      expect(calls.login).toBe(++expected);
    }
  });

  it('setup problems reset the failure count and the offline flag', async () => {
    const { host, job } = await setup({ respond: false });
    host.respond(/.*/, new Error('ECONNREFUSED'));
    for (let i = 0; i < 3; i++) await job('health').catch(() => undefined);
    expect(await host.store.get('offline')).toBe(true);
    host.setConfig(nasConfig({ lanHosts: [] }));
    await job('health');
    expect(await host.store.get('offline')).toBe(false);
    host.setConfig(nasConfig());
    for (let i = 0; i < 2; i++) await job('health').catch(() => undefined);
    expect(host.published.filter((p) => p.name === 'device.offline')).toHaveLength(1); // not yet a second one
    await job('health').catch(() => undefined);
    expect(host.published.filter((p) => p.name === 'device.offline')).toHaveLength(2);
  });
});
