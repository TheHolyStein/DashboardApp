import { describe, expect, it } from 'vitest';
import { createMockHost, loadFixture } from '@dash/module-kit/testing';
import manifest from '../manifest.js';
import { createSnmpAdapter, type HostSnmp, type SnmpTarget, type SnmpVarbind } from '../server/snmp.js';
import { dir, HOST, nasConfig } from './helpers.js';

function fakeSnmp(): HostSnmp & { targets: SnmpTarget[] } {
  const rows = loadFixture<SnmpVarbind[]>(dir, 'snmp-walk');
  const targets: SnmpTarget[] = [];
  return {
    targets,
    get: (t, oids) => {
      targets.push(t);
      return Promise.resolve(rows.filter((r) => oids.includes(r.oid)));
    },
    walk: (t, root) => {
      targets.push(t);
      return Promise.resolve(rows.filter((r) => r.oid.startsWith(`${root}.`)));
    },
  };
}

describe('snmp adapter', () => {
  it('walk fixture maps to NasReading', async () => {
    const host = createMockHost(manifest);
    await host.secrets.set('community', 'public-community');
    const snmp = fakeSnmp();
    const reading = await createSnmpAdapter(snmp).read(host, nasConfig({ adapter: 'snmp' }));
    expect(reading).toEqual({
      model: 'DS920+',
      dsmVersion: 'DSM 7.2.1-69057',
      uptimeSec: 185412,
      tempC: 47,
      volumes: [{ id: 'volume_1', name: 'Volume 1', status: 'degraded', usedBytes: 1914880000000, totalBytes: 3829760000000, raid: 'unknown' }],
      disks: [
        { id: 'disk0', name: 'Disk 1', model: 'WD40EFRX-68N32N0', status: 'normal', smart: 'n/a', tempC: 34, badSectors: null },
        { id: 'disk1', name: 'Disk 2', model: 'WD40EFRX-68N32N0', status: 'warning', smart: 'n/a', tempC: 41, badSectors: null },
      ],
    });
  });

  it('talks only to the configured host on the lanDevice rule', async () => {
    const host = createMockHost(manifest);
    await host.secrets.set('community', 'c');
    const snmp = fakeSnmp();
    await createSnmpAdapter(snmp).read(host, nasConfig({ adapter: 'snmp' }));
    expect(new Set(snmp.targets.map((t) => `${t.rule}:${t.host}:${t.port}`))).toEqual(new Set([`lanDevice:${HOST}:161`]));
  });

  it('needs an address and a community string', async () => {
    const host = createMockHost(manifest);
    await expect(createSnmpAdapter(fakeSnmp()).read(host, nasConfig({ lanHosts: [] }))).rejects.toMatchObject({ code: 'invalid' });
    await expect(createSnmpAdapter(fakeSnmp()).read(host, nasConfig())).rejects.toMatchObject({ code: 'invalid' });
  });
});
