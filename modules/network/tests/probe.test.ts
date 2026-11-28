import { describe, expect, it } from 'vitest';
import { counterDelta, decideOnline, parseDefaultRoute, throughput, allowedTargets } from '../server/probe.js';
import { DashError } from '@dash/contract';
import { setup } from './helpers.js';
import { config } from '../manifest.js';

describe('decideOnline', () => {
  it('single failure does not flip', () => {
    expect(decideOnline([true, true, false])).toBe('unchanged');
    expect(decideOnline([false])).toBe('unchanged');
    expect(decideOnline([false, false])).toBe('unchanged');
  });
  it('3 failures decide offline, 2 successes decide online', () => {
    expect(decideOnline([true, false, false, false])).toBe(false);
    expect(decideOnline([false, false, false, true, true])).toBe(true);
    expect(decideOnline([false, false, false, true])).toBe('unchanged');
  });
});

describe('local readings', () => {
  it('parses the default route', () => {
    const text = 'Iface\tDestination\tGateway\tFlags\nenp1\t00000000\t0100A8C0\t0003\nenp1\t0000A8C0\t00000000\t0001\n';
    expect(parseDefaultRoute(text)).toEqual({ iface: 'enp1', gateway: '192.168.0.1' });
    expect(parseDefaultRoute('Iface\tDestination\tGateway\tFlags\n')).toBeNull();
  });

  it('throughput computed from two counter readings incl. counter wrap', () => {
    const a = { rx: 1_000_000, tx: 500_000, atMs: 0 };
    const b = { rx: 2_250_000, tx: 625_000, atMs: 10_000 };
    expect(throughput(a, b)).toEqual({ down: 1, up: 0.1 });
    // 32-bit wrap: 4_294_967_196 -> 100 is 200 bytes
    expect(counterDelta(2 ** 32 - 100, 100)).toBe(200);
    const wrapped = throughput({ rx: 2 ** 32 - 625_000, tx: 0, atMs: 0 }, { rx: 625_000, tx: 0, atMs: 10_000 });
    expect(wrapped?.down).toBe(1);
    expect(throughput(a, { ...b, atMs: 0 })).toBeNull();
  });

  it('only probes hosts the manifest allows', () => {
    expect(allowedTargets(['1.1.1.1', 'evil.example', '9.9.9.9'])).toEqual(['1.1.1.1', '9.9.9.9']);
  });
});

describe('probe job', () => {
  it('probes each target with a 3 s timeout and pushes the snapshot', async () => {
    const { host, job } = await setup();
    await job('probe');
    expect(host.requests.map((r) => [r.url, r.opts?.method, r.opts?.timeoutMs])).toEqual([
      ['https://1.1.1.1/', 'HEAD', 3000],
      ['https://9.9.9.9/', 'HEAD', 3000],
    ]);
    const snap = host.pushed.at(-1)?.data as { online: boolean; lossPct: number; latencyMs: number };
    expect(snap).toMatchObject({ online: true, lossPct: 0, latencyMs: 0, down: null, up: null });
  });

  it('computes rates from the second run on and stores every series', async () => {
    const { host, sys, job } = await setup();
    sys.files.set('/sys/class/net/enp1/statistics/rx_bytes', '1000000');
    sys.files.set('/sys/class/net/enp1/statistics/tx_bytes', '0');
    await job('probe');
    host.advance(10_000);
    sys.files.set('/sys/class/net/enp1/statistics/rx_bytes', '2250000');
    sys.files.set('/sys/class/net/enp1/statistics/tx_bytes', '125000');
    await job('probe');
    expect(host.pushed.at(-1)?.data).toMatchObject({ down: 1, up: 0.1 });
    const series = host.store.db.all<{ series: string }>('SELECT DISTINCT series FROM m_network_samples ORDER BY series');
    expect(series.map((r) => r.series)).toEqual(['dns', 'gateway', 'latency', 'loss', 'rx', 'tx']);
  });
});

describe('probe edge cases', () => {
  it('a Response too large error still proves the path', async () => {
    const { host, job } = await setup();
    host.http.fetch = (() => Promise.reject(new DashError('upstream', 'Response too large')));
    await job('probe');
    expect(host.pushed.at(-1)?.data).toMatchObject({ lossPct: 0 });
    const loss = host.store.db.get<{ v: number }>("SELECT v FROM m_network_samples WHERE series = 'loss'");
    expect(loss?.v).toBe(0);
  });

  it('other upstream errors count as lost', async () => {
    const { host, job } = await setup();
    host.http.fetch = (() => Promise.reject(new DashError('upstream', 'timeout')));
    await job('probe');
    expect(host.pushed.at(-1)?.data).toMatchObject({ lossPct: 100, latencyMs: null });
  });
});

describe('config', () => {
  it('derives lanHosts from the router host', () => {
    expect(config.parse({ router: { kind: 'fritzbox', host: '192.168.0.1' }, lanHosts: ['evil'] }).lanHosts).toEqual(['192.168.0.1']);
    expect(config.parse({}).lanHosts).toEqual([]);
    expect(config.parse({ router: { kind: 'none', host: '10.0.0.1' } }).lanHosts).toEqual([]);
  });
});
