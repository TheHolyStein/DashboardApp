import { describe, expect, it } from 'vitest';
import { isRandomMac, normalizeMac, ouiCount, vendorOf } from '../server/oui.js';
import { setup } from './helpers.js';

const PI = { ip: '192.168.0.20', mac: 'b8:27:eb:11:22:33' };
const PHONE = { ip: '192.168.0.31', mac: 'da:a1:19:00:00:01' }; // locally administered
const PHONE2 = { ip: '192.168.0.32', mac: 'da:a1:19:00:00:02' };
const STRANGER = { ip: '192.168.0.40', mac: '00:11:32:aa:bb:cc' };
const DAY = 86_400_000;

describe('oui', () => {
  it('bundles a representative vendor list and flags random MACs', () => {
    expect(ouiCount()).toBeGreaterThanOrEqual(50);
    expect(vendorOf('B8:27:EB:11:22:33')).toBe('Raspberry Pi');
    expect(vendorOf('aa:bb:cc:00:00:00')).toBeNull();
    expect(isRandomMac(PHONE.mac)).toBe(true);
    expect(isRandomMac(PI.mac)).toBe(false);
    expect(normalizeMac('B8-27-EB-11-22-33')).toBe('b8:27:eb:11:22:33');
    expect(normalizeMac('nonsense')).toBeNull();
  });
});

describe('devices job', () => {
  it('the first scan only fills the table', async () => {
    const { host, sys, job } = await setup();
    sys.scan = [PI, STRANGER];
    await job('devices');
    expect(host.published).toEqual([]);
    expect(host.notified).toEqual([]);
    expect(host.store.db.all('SELECT mac FROM m_network_devices')).toHaveLength(2);
  });

  it('new MAC publishes net.device.unknown once', async () => {
    const { host, sys, job } = await setup();
    sys.scan = [PI];
    await job('devices');
    sys.scan = [PI, STRANGER];
    host.advance(300_000);
    await job('devices');
    await job('devices');
    expect(host.published).toEqual([
      { name: 'net.device.unknown', payload: { mac: STRANGER.mac, ip: STRANGER.ip, vendor: 'Synology' } },
    ]);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ level: 'warn', dedupeKey: `net.unknown.${STRANGER.mac}`, titleKey: 'm.network.notify.unknown' });
    expect(host.pushed.at(-1)?.data).toMatchObject({ devices: { known: 0, unknown: 2 } });
  });

  it('an empty first scan does not baseline', async () => {
    const { host, sys, job } = await setup();
    sys.scan = [];
    await job('devices');
    sys.scan = [PI];
    await job('devices');
    sys.scan = [PI, STRANGER];
    await job('devices');
    expect(host.published.map((p) => (p.payload as { mac: string }).mac)).toEqual([STRANGER.mac]);
  });

  it('known MAC never alerts', async () => {
    const { host, sys, job } = await setup({ config: { knownDevices: [{ mac: 'B8:27:EB:11:22:33', name: 'Pi', icon: 'server' }] } });
    sys.scan = [STRANGER];
    await job('devices');
    sys.scan = [STRANGER, PI];
    await job('devices');
    expect(host.published).toEqual([]);
    expect(host.notified).toEqual([]);
    expect(host.pushed.at(-1)?.data).toMatchObject({ devices: { known: 1, unknown: 1 } });
  });

  it('alertUnknown off keeps quiet', async () => {
    const { host, sys, job } = await setup({ config: { alertUnknown: false } });
    sys.scan = [PI];
    await job('devices');
    sys.scan = [PI, STRANGER];
    await job('devices');
    expect(host.published).toEqual([]);
  });

  it('random MACs are throttled to one alert per day', async () => {
    const { host, sys, job } = await setup();
    sys.scan = [PI];
    await job('devices');
    sys.scan = [PI, PHONE];
    await job('devices');
    sys.scan = [PI, PHONE, PHONE2];
    host.advance(3_600_000);
    await job('devices');
    expect(host.published.map((p) => (p.payload as { mac: string }).mac)).toEqual([PHONE.mac]);
    const phone3 = { ip: '192.168.0.33', mac: 'da:a1:19:00:00:03' };
    sys.scan = [PI, PHONE, PHONE2, phone3];
    host.advance(DAY);
    await job('devices');
    expect(host.published).toHaveLength(2);
  });

  it('helper missing → unavailable, job resolves', async () => {
    const { host, sys, job, router } = await setup();
    sys.scan = null;
    await expect(job('devices')).resolves.toBeUndefined();
    expect(host.published).toEqual([]);
    const res = await router.call('GET', '/devices', { level: 'view' });
    expect(res.body).toEqual({ available: false, devices: [] });
  });
});

describe('device routes', () => {
  it('GET lists devices; PUT names one and adds it to the known set', async () => {
    const { host, sys, job, router } = await setup();
    sys.scan = [PI, STRANGER];
    await job('devices');
    const before = (await router.call('GET', '/devices', { level: 'view' })).body as { available: boolean; devices: Array<{ mac: string; known: boolean }> };
    expect(before.available).toBe(true);
    expect(before.devices.map((d) => d.known)).toEqual([false, false]);

    const put = await router.call('PUT', `/devices/${STRANGER.mac}`, { level: 'edit', body: { name: ' NAS ', icon: 'nas' } });
    expect(put.status).toBe(200);
    const after = (await router.call('GET', '/devices', { level: 'view' })).body as { devices: Array<{ mac: string; name: string | null; known: boolean }> };
    expect(after.devices.find((d) => d.mac === STRANGER.mac)).toMatchObject({ known: true, name: 'NAS' });
    expect(host.pushed.at(-1)?.data).toMatchObject({ devices: { known: 1, unknown: 1 } });
  });

  it('DELETE un-names a device', async () => {
    const { sys, job, router } = await setup();
    sys.scan = [STRANGER];
    await job('devices');
    await router.call('PUT', `/devices/${STRANGER.mac}`, { level: 'edit', body: { name: 'NAS', icon: '' } });
    expect((await router.call('DELETE', `/devices/${STRANGER.mac}`, { level: 'view' })).status).toBe(403);
    expect((await router.call('DELETE', `/devices/${STRANGER.mac}`, { level: 'edit' })).status).toBe(204);
    const list = (await router.call('GET', '/devices', { level: 'view' })).body as { devices: Array<{ known: boolean }> };
    expect(list.devices[0]?.known).toBe(false);
  });

  it('PUT needs edit, a valid body and a device we have seen', async () => {
    const { router } = await setup();
    expect((await router.call('PUT', `/devices/${PI.mac}`, { level: 'view', body: { name: 'x', icon: '' } })).status).toBe(403);
    expect((await router.call('PUT', `/devices/${PI.mac}`, { level: 'edit', body: { name: '', icon: '' } })).status).toBe(422);
    expect((await router.call('PUT', `/devices/${PI.mac}`, { level: 'edit', body: { name: 'Pi', icon: '' } })).status).toBe(404);
    expect((await router.call('PUT', '/devices/not-a-mac', { level: 'edit', body: { name: 'Pi', icon: '' } })).status).toBe(404);
  });
});
