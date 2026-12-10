import net from 'node:net';
import { z } from 'zod';

export const NETSCAN_SOCKET = '/run/dashboard/netscan.sock';

export type ArpDevice = { ip: string; mac: string };
export type MdnsHost = { name: string; ip: string };

/** The helper's answers; null means the helper is not there (or answered garbage), which is a state, not an error. */
export interface Netscan {
  arp(): Promise<ArpDevice[] | null>;
  mdns(service: string, timeoutMs?: number): Promise<MdnsHost[] | null>;
}

const ArpReply = z.object({
  devices: z.array(z.object({ ip: z.string(), mac: z.string().regex(/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/) })).max(1024),
});
const MdnsReply = z.object({ hosts: z.array(z.object({ name: z.string().max(253), ip: z.string() })).max(256) });

/** One request, one reply line, over the unix socket. Resolves undefined when it cannot connect, times out or breaks. */
export function exchange(socketPath: string, request: unknown, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve) => {
    const conn = net.createConnection(socketPath);
    let buffer = '';
    const done = (v: unknown): void => {
      conn.destroy();
      resolve(v);
    };
    conn.setEncoding('utf8');
    conn.setTimeout(timeoutMs, () => done(undefined));
    conn.once('error', () => done(undefined));
    conn.once('connect', () => conn.write(`${JSON.stringify(request)}\n`));
    conn.on('data', (chunk: string) => {
      buffer += chunk;
      if (buffer.length > 1_000_000) return done(undefined);
      const nl = buffer.indexOf('\n');
      if (nl === -1) return;
      try {
        done(JSON.parse(buffer.slice(0, nl)));
      } catch {
        done(undefined);
      }
    });
  });
}

export function createNetscan(socketPath = NETSCAN_SOCKET): Netscan {
  return {
    async arp() {
      const parsed = ArpReply.safeParse(await exchange(socketPath, { op: 'arp' }, 8000));
      return parsed.success ? parsed.data.devices : null;
    },
    async mdns(service, timeoutMs = 3000) {
      const parsed = MdnsReply.safeParse(await exchange(socketPath, { op: 'mdns', service, timeoutMs }, timeoutMs + 3000));
      return parsed.success ? parsed.data.hosts : null;
    },
  };
}

export const missingNetscan: Netscan = { arp: () => Promise.resolve(null), mdns: () => Promise.resolve(null) };
