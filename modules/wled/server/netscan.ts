import net from 'node:net';
import { z } from 'zod';

/** The helper socket the network module's launcher side provides (newline-delimited JSON). */
export const DEFAULT_NETSCAN_SOCKET = '/run/dashboard/netscan.sock';

const Reply = z.object({ hosts: z.array(z.object({ name: z.string(), ip: z.string() })) });
export type Discovered = z.infer<typeof Reply>['hosts'][number];

export type DiscoverResult = { hosts: Discovered[]; unavailable: boolean };

/**
 * Asks the netscan helper for `_wled._tcp` hosts (3 s mDNS). A missing or broken socket is not an error:
 * the answer is no hosts and `unavailable: true`.
 */
export function discover(socketPath: string, timeoutMs = 3000): Promise<DiscoverResult> {
  return new Promise((resolve) => {
    const unavailable: DiscoverResult = { hosts: [], unavailable: true };
    let buf = '';
    let done = false;
    const sock = net.createConnection(socketPath);
    const finish = (r: DiscoverResult): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sock.destroy();
      resolve(r);
    };
    // The helper itself waits `timeoutMs`; allow it a second to answer.
    const timer = setTimeout(() => finish(unavailable), timeoutMs + 1000);
    sock.setEncoding('utf8');
    sock.on('connect', () => sock.write(`${JSON.stringify({ op: 'mdns', service: '_wled._tcp', timeoutMs })}\n`));
    sock.on('data', (chunk: string) => {
      buf += chunk;
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      try {
        const parsed = Reply.safeParse(JSON.parse(buf.slice(0, nl)));
        finish(parsed.success ? { hosts: parsed.data.hosts, unavailable: false } : unavailable);
      } catch {
        finish(unavailable);
      }
    });
    sock.on('error', () => finish(unavailable));
    sock.on('close', () => finish(unavailable));
  });
}
