import { createMockHostWithSetup, createMockRouter, type MockHost } from '@dash/module-kit/testing';
import { createServer } from '../server/index.js';
import type { Sys } from '../server/sys.js';
import type { Config } from '../manifest.js';
import type { ArpDevice } from '../server/netscan-client.js';

export const T0 = new Date('2026-03-01T12:00:00.000Z');

export interface FakeSys extends Sys {
  files: Map<string, string>;
  gatewayUp: boolean;
  dnsOk: boolean;
  /** What the helper's ARP scan returns; null = helper not running. */
  scan: ArpDevice[] | null;
}

export function fakeSys(): FakeSys {
  const sys: FakeSys = {
    files: new Map([['/proc/net/route', 'Iface\tDestination\tGateway\tFlags\nenp1\t00000000\t0100A8C0\t0003\n']]),
    gatewayUp: true,
    dnsOk: true,
    scan: [],
    readText: (p) => Promise.resolve(sys.files.get(p)),
    tcpReach: () => Promise.resolve(sys.gatewayUp),
    resolve: () => (sys.dnsOk ? Promise.resolve() : Promise.reject(new Error('nxdomain'))),
    netscan: { arp: () => Promise.resolve(sys.scan), mdns: () => Promise.resolve(null) },
  };
  return sys;
}

export async function setup(opts: { sys?: FakeSys; config?: Partial<Config>; online?: boolean } = {}) {
  const sys = opts.sys ?? fakeSys();
  const server = createServer(sys);
  const host: MockHost = await createMockHostWithSetup(server, {
    now: T0,
    prepare: (h) => {
      h.setConfig(opts.config ?? {});
    },
  });
  host.respond('1.1.1.1', { status: 200, data: '' });
  host.respond('9.9.9.9', { status: 200, data: '' });
  host.respond('speed.cloudflare.com', { status: 200, data: new Uint8Array(1_250_000) });
  // `net.up = false` makes the probe targets unreachable.
  const net = { up: true };
  const realFetch = host.http.fetch.bind(host.http);
  host.http.fetch = ((url: string, o?: Parameters<typeof realFetch>[1]) =>
    !net.up && /1\.1\.1\.1|9\.9\.9\.9/.test(url) ? Promise.reject(new Error('unreachable')) : realFetch(url, o));
  const job = (name: 'probe' | 'devices' | 'speedtest' | 'compact', signal = new AbortController().signal): Promise<void> => {
    const fn = server.jobs?.[name];
    if (!fn) throw new Error(`no job ${name}`);
    return fn({ host, instance: null, signal });
  };
  return { host, sys, server, net, job, router: createMockRouter(server, host) };
}
