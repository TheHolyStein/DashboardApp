import { describe, expect, it } from 'vitest';
import { loadFixture } from '@dash/module-kit/testing';
import { createMockHost } from '@dash/module-kit/testing';
import manifest from '../manifest.js';
import { createDsmAdapter } from '../server/dsm.js';
import { dir, HOST, nasConfig, PASSWORD, respondDsm } from './helpers.js';

async function hostWithPassword() {
  const host = createMockHost(manifest);
  await host.secrets.set('password', PASSWORD);
  return host;
}

describe('dsm adapter', () => {
  it('dsm fixtures map to exact NasReading', async () => {
    const host = await hostWithPassword();
    respondDsm(host);
    const reading = await createDsmAdapter().read(host, nasConfig());
    expect(reading).toEqual({
      model: 'DS920+',
      dsmVersion: 'DSM 7.2.1-69057 Update 5',
      uptimeSec: 185412,
      tempC: 47,
      volumes: [
        { id: 'volume_1', name: 'Volume 1', status: 'normal', usedBytes: 1915000000000, totalBytes: 3830000000000, raid: 'raid_1' },
      ],
      disks: [
        { id: 'sata1', name: 'Drive 1', model: 'WD40EFRX-68N32N0', status: 'normal', smart: 'normal', tempC: 34, badSectors: 0 },
        { id: 'sata2', name: 'Drive 2', model: 'WD40EFRX-68N32N0', status: 'warning', smart: 'warning', tempC: 41, badSectors: 3 },
      ],
    });
  });

  it('sends the password in a POST body, never in a URL', async () => {
    const host = await hostWithPassword();
    respondDsm(host);
    await createDsmAdapter().read(host, nasConfig());
    expect(host.requests.every((r) => !r.url.includes(PASSWORD))).toBe(true);
    expect(host.requests.every((r) => r.opts?.rule === 'lanDevice')).toBe(true);
    expect(host.requests[0]?.url.startsWith(`https://${HOST}:5001/webapi/`)).toBe(true);
  });

  it('error 119 triggers one re-login and retry', async () => {
    const host = await hostWithPassword();
    const calls = respondDsm(host);
    const adapter = createDsmAdapter();
    await adapter.read(host, nasConfig());
    expect(calls.login).toBe(1);
    const again = respondDsm(host, { errors119: 1 });
    // the new responder wraps the old one; count only from here
    again.login = 0;
    await adapter.read(host, nasConfig());
    expect(again.login).toBe(1);
  });

  it('a second 119 after the re-login is an upstream error, not a loop', async () => {
    const host = await hostWithPassword();
    respondDsm(host, { errors119: 50 });
    await expect(createDsmAdapter().read(host, nasConfig())).rejects.toMatchObject({ code: 'upstream' });
  });

  it('a rejected login is an upstream error that does not contain the password', async () => {
    const host = await hostWithPassword();
    host.respond('query.cgi', { data: loadFixture(dir, 'dsm-info-api') });
    host.respond('auth.cgi', { data: { success: false, error: { code: 400 } } });
    const err = await createDsmAdapter().read(host, nasConfig()).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'upstream' });
    expect(String((err as Error).message)).not.toContain(PASSWORD);
  });

  it('chooses the highest supported version of each API', async () => {
    const host = await hostWithPassword();
    respondDsm(host);
    await createDsmAdapter().read(host, nasConfig());
    const bodies = host.requests.map((r) => (typeof r.opts?.body === 'string' ? new URLSearchParams(r.opts.body) : null));
    expect(bodies.find((b) => b?.get('api') === 'SYNO.Core.System')?.get('version')).toBe('3');
    expect(bodies.find((b) => b?.get('api') === 'SYNO.API.Auth')?.get('version')).toBe('6');
  });

  it('refuses allowSelfSigned with a setup error instead of skipping verification', async () => {
    const host = await hostWithPassword();
    respondDsm(host);
    await expect(createDsmAdapter().read(host, nasConfig({ allowSelfSigned: true }))).rejects.toMatchObject({ code: 'invalid' });
    expect(host.requests).toHaveLength(0);
  });
});
