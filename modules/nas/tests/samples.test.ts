import { describe, expect, it } from 'vitest';
import { applyMigrations, createMockHost } from '@dash/module-kit/testing';
import manifest, { config as configSchema } from '../manifest.js';
import server from '../server/index.js';
import { compact, record } from '../server/samples.js';
import { createDsmAdapter } from '../server/dsm.js';
import { HOST, nasConfig, PASSWORD, respondDsm } from './helpers.js';

const rows = (host: ReturnType<typeof createMockHost>, res: number) =>
  host.store.db.all<{ series: string; t: number; v: number }>('SELECT series, t, v FROM m_nas_samples WHERE res = ? ORDER BY t', [res]);

describe('sample compaction', () => {
  it('rolls up raw rows after a 25 h gap instead of dropping them', () => {
    const host = createMockHost(manifest);
    applyMigrations(host, server.migrations ?? []);
    const start = new Date('2026-11-20T10:00:00.000Z');
    record(host.store.db, start, [{ series: 'temp', v: 40 }]);
    record(host.store.db, new Date(start.getTime() + 30_000), [{ series: 'temp', v: 44 }]);
    compact(host.store.db, new Date(start.getTime() + 25 * 3_600_000)); // the host was down for 25 h
    expect(rows(host, 0)).toEqual([]);
    expect(rows(host, 60)).toEqual([{ series: 'temp', t: Date.parse('2026-11-20T10:00:00.000Z'), v: 42 }]);
    expect(rows(host, 3600)).toEqual([{ series: 'temp', t: Date.parse('2026-11-20T10:00:00.000Z'), v: 42 }]);
  });

  it('rolls up minute rows into hours after a gap of more than 30 days', () => {
    const host = createMockHost(manifest);
    applyMigrations(host, server.migrations ?? []);
    const start = new Date('2026-09-01T10:00:00.000Z');
    record(host.store.db, start, [{ series: 'temp', v: 50 }]);
    compact(host.store.db, new Date(start.getTime() + 2 * 3_600_000)); // minute row exists
    compact(host.store.db, new Date(start.getTime() + 40 * 86_400_000));
    expect(rows(host, 60)).toEqual([]);
    expect(rows(host, 3600)).toEqual([{ series: 'temp', t: Date.parse('2026-09-01T10:00:00.000Z'), v: 50 }]);
  });
});

describe('address config', () => {
  it('derives lanHosts from address and overwrites a supplied lanHosts', () => {
    expect(configSchema.parse({ address: HOST }).lanHosts).toEqual([HOST]);
    expect(configSchema.parse({ address: HOST, lanHosts: ['10.9.9.9'] }).lanHosts).toEqual([HOST]);
    expect(configSchema.parse({ lanHosts: ['10.9.9.9'] }).lanHosts).toEqual([]);
  });

  it('rejects an address that is not a host name or IP', () => {
    expect(configSchema.safeParse({ address: 'http://nas/x' }).success).toBe(false);
    expect(configSchema.safeParse({ address: 'nas.local' }).success).toBe(true);
  });

  it('the DSM adapter requests the configured address', async () => {
    const host = createMockHost(manifest);
    await host.secrets.set('password', PASSWORD);
    respondDsm(host);
    await createDsmAdapter().read(host, nasConfig({ address: '192.168.1.77' }));
    expect(host.requests.every((r) => r.url.includes('192.168.1.77'))).toBe(true);
    expect(host.requests.length).toBeGreaterThan(0);
  });
});
