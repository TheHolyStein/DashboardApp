import { promises as dns } from 'node:dns';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import { createNetscan, missingNetscan, type Netscan } from './netscan-client.js';

/** Everything the probe job reads from the local machine. Injected so tests never touch the real system or network. */
export interface Sys {
  /** File contents, or undefined when it cannot be read. */
  readText(path: string): Promise<string | undefined>;
  /** True when the host answers on any port (a refused connection also proves it is up). IPv4 literals only. */
  tcpReach(ip: string, ports: readonly number[], timeoutMs: number): Promise<boolean>;
  /** Resolves `name`; rejects when it fails. */
  resolve(name: string): Promise<void>;
  /** The privileged helper (ARP table, mDNS); its methods answer null when it is not running. */
  netscan: Netscan;
}

function tryPort(ip: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = net.createConnection({ host: ip, port });
    const finish = (ok: boolean): void => {
      socket.destroy();
      done(ok);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', (e: NodeJS.ErrnoException) => finish(e.code === 'ECONNREFUSED'));
  });
}

export const realSys: Sys = {
  readText: (path) => readFile(path, 'utf8').then((s) => s, () => undefined),
  async tcpReach(ip, ports, timeoutMs) {
    if (!net.isIPv4(ip)) return false;
    const results = await Promise.all(ports.map((p) => tryPort(ip, p, timeoutMs)));
    return results.some(Boolean);
  },
  async resolve(name) {
    await dns.resolve(name);
  },
  netscan: createNetscan(),
};

/** Used by the test runner's contract suites: reports nothing, touches nothing. */
export const nullSys: Sys = {
  readText: () => Promise.resolve(undefined),
  tcpReach: () => Promise.resolve(false),
  resolve: () => Promise.reject(new Error('no system access')),
  netscan: missingNetscan,
};
