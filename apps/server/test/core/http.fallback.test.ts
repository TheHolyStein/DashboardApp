import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { makeHttp, startServer, type TestServer } from './http-env.ts';

let srv: TestServer | undefined;
afterEach(async () => {
  await srv?.close();
  srv = undefined;
});

const DNS = { 'feed.example': ['93.184.216.34', '93.184.216.35'] };
const URL_ = 'http://feed.example/x';

async function deadPort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

describe('host.http address fallback', () => {
  it('falls back to the next address when the connection is refused', async () => {
    srv = await startServer((_q, res) => res.end('ok'));
    const dead = await deadPort();
    const env = makeHttp({ outbound: [{ kind: 'publicUrl' }], dns: DNS, portFor: (a) => (a === '93.184.216.34' ? dead : srv!.port) });
    const r = await env.http.fetch(URL_, { rule: 'publicUrl', method: 'POST', body: 'x', as: 'text' });
    expect(r.status).toBe(200);
    expect(srv.hits).toHaveLength(1);
  });

  it('does not retry a POST on the next address after the body was sent and the connection reset', async () => {
    let hits = 0;
    const first = await startServer((q) => {
      hits++;
      q.socket.destroy(); // reset after the request arrived
    });
    const second = await startServer((_q, res) => {
      hits++;
      res.end('ok');
    });
    try {
      const env = makeHttp({
        outbound: [{ kind: 'publicUrl' }],
        dns: DNS,
        portFor: (a) => (a === '93.184.216.34' ? first.port : second.port),
      });
      await expect(env.http.fetch(URL_, { rule: 'publicUrl', method: 'POST', body: 'payload' })).rejects.toMatchObject({ code: 'upstream' });
      expect(hits).toBe(1);
      expect(second.hits).toHaveLength(0);
    } finally {
      await first.close();
      await second.close();
    }
  });
});
