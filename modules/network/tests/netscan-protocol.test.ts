import { describe, expect, it, vi } from 'vitest';
import {
  buildMdnsQuery, createBackend, handleLine, MAX_MDNS, type UdpSocket, parseArpTable, parseMdnsResponse, parseRequest, sweepTargets, type Backend,
} from '../helper/netscan.js';

const backend = (): Backend & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    arp: () => (calls.push('arp'), Promise.resolve([{ ip: '192.168.0.2', mac: 'aa:bb:cc:dd:ee:ff' }])),
    mdns: (service, timeoutMs) => (calls.push(`mdns ${service} ${timeoutMs}`), Promise.resolve([{ name: 'wled-1', ip: '192.168.0.50' }])),
  };
};

describe('netscan protocol', () => {
  it('helper rejects invalid service string', async () => {
    const b = backend();
    for (const service of ['wled', '_wled._icmp', '_wled._tcp.evil', '_WLED._tcp', '_wled._tcp\n', '', 5, '_x._tcp; rm -rf /']) {
      const res = await handleLine(JSON.stringify({ op: 'mdns', service }), b);
      expect(res).toEqual({ error: 'invalid service' });
    }
    expect(b.calls).toEqual([]);
  });

  it('helper rejects unknown op', async () => {
    const b = backend();
    for (const line of ['{"op":"exec","cmd":"ls"}', '{"op":"ARP"}', '{}', '[]', '"arp"', 'nope', '{"op":"arp","extra":1}']) {
      expect(await handleLine(line, b)).toHaveProperty('error');
    }
    expect(b.calls).toEqual([]);
  });

  it('caps timeoutMs at 5000 and defaults it to 3000', async () => {
    const b = backend();
    expect(await handleLine('{"op":"mdns","service":"_wled._tcp","timeoutMs":999999}', b)).toEqual({ hosts: [{ name: 'wled-1', ip: '192.168.0.50' }] });
    await handleLine('{"op":"mdns","service":"_wled._tcp"}', b);
    expect(b.calls).toEqual(['mdns _wled._tcp 5000', 'mdns _wled._tcp 3000']);
    expect(parseRequest('{"op":"mdns","service":"_wled._tcp","timeoutMs":"x"}')).toEqual({ ok: false, error: 'invalid timeoutMs' });
  });

  it('answers arp and survives a failing backend', async () => {
    expect(await handleLine('{"op":"arp"}', backend())).toEqual({ devices: [{ ip: '192.168.0.2', mac: 'aa:bb:cc:dd:ee:ff' }] });
    const broken: Backend = { arp: () => Promise.reject(new Error('EACCES /proc/net/arp')), mdns: () => Promise.reject(new Error('x')) };
    expect(await handleLine('{"op":"arp"}', broken)).toEqual({ error: 'scan failed' });
  });

  it('parses the neighbour table: complete entries only', () => {
    const text = [
      'IP address       HW type     Flags       HW address            Mask     Device',
      '192.168.0.1      0x1         0x2         3C:A6:2F:00:00:01     *        enp1',
      '192.168.0.9      0x1         0x0         00:00:00:00:00:00     *        enp1',
      '192.168.0.10     0x1         0x2         aa:bb:cc:dd:ee:0a     *        enp1',
      'garbage',
    ].join('\n');
    expect(parseArpTable(text)).toEqual([
      { ip: '192.168.0.1', mac: '3c:a6:2f:00:00:01' },
      { ip: '192.168.0.10', mac: 'aa:bb:cc:dd:ee:0a' },
    ]);
  });

  it('sweeps the other 253 hosts of the /24', () => {
    const t = sweepTargets('192.168.7.5');
    expect(t).toHaveLength(253);
    expect(t).not.toContain('192.168.7.5');
    expect(t[0]).toBe('192.168.7.1');
  });

  it('builds a PTR query and reads a PTR+SRV+A answer', () => {
    const q = buildMdnsQuery('_wled._tcp');
    expect(q.readUInt16BE(4)).toBe(1);
    expect(q.subarray(12, 18).toString('latin1')).toBe('\u0005_wled');

    const name = (n: string): Buffer => Buffer.concat([...n.split('.').map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), Buffer.from([0])]);
    const rr = (n: string, type: number, rdata: Buffer): Buffer => {
      const h = Buffer.alloc(10);
      h.writeUInt16BE(type, 0);
      h.writeUInt16BE(1, 2);
      h.writeUInt16BE(rdata.length, 8);
      return Buffer.concat([name(n), h, rdata]);
    };
    const header = Buffer.alloc(12);
    header.writeUInt16BE(0x8400, 2);
    header.writeUInt16BE(3, 6);
    const srvData = Buffer.concat([Buffer.alloc(6), name('wled-1.local')]);
    const msg = Buffer.concat([
      header,
      rr('_wled._tcp.local', 12, name('wled-1._wled._tcp.local')),
      rr('wled-1._wled._tcp.local', 33, srvData),
      rr('wled-1.local', 1, Buffer.from([192, 168, 0, 50])),
    ]);
    expect(parseMdnsResponse(msg, '_wled._tcp', '192.168.0.99')).toEqual([{ name: 'wled-1', ip: '192.168.0.50' }]);
    expect(parseMdnsResponse(Buffer.from([1, 2, 3]), '_wled._tcp', '192.168.0.99')).toEqual([]);
  });
});

describe('mdns backend socket lifecycle', () => {
  function fakeSocket() {
    const handlers: Record<string, (...a: never[]) => void> = {};
    const sock = {
      closes: 0,
      on: (e: string, cb: (...a: never[]) => void) => void (handlers[e] = cb),
      bind: (_p: number, cb: () => void) => cb(),
      send: () => undefined,
      close() {
        this.closes++;
        if (this.closes > 1) throw new Error('ERR_SOCKET_DGRAM_NOT_RUNNING');
      },
    };
    return { sock, handlers, asSocket: sock as unknown as UdpSocket };
  }

  it('closes once when an error is followed by the timeout', async () => {
    vi.useFakeTimers();
    try {
      const f = fakeSocket();
      const backend = createBackend({ socket: () => f.asSocket });
      const p = backend.mdns('_wled._tcp', 3000);
      (f.handlers['error'] as () => void)();
      await expect(p).resolves.toEqual([]);
      expect(() => vi.advanceTimersByTime(5000)).not.toThrow();
      expect(f.sock.closes).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('survives a close that throws and resolves on timeout', async () => {
    vi.useFakeTimers();
    try {
      const f = fakeSocket();
      f.sock.closes = 1; // the next close throws
      const backend = createBackend({ socket: () => f.asSocket });
      const p = backend.mdns('_wled._tcp', 100);
      vi.advanceTimersByTime(200);
      await expect(p).resolves.toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses more than the allowed concurrent scans', async () => {
    vi.useFakeTimers();
    try {
      const backend = createBackend({ socket: () => fakeSocket().asSocket });
      const running = Array.from({ length: MAX_MDNS }, () => backend.mdns('_wled._tcp', 1000));
      await expect(backend.mdns('_wled._tcp', 1000)).rejects.toThrow('busy');
      vi.advanceTimersByTime(1000);
      await Promise.all(running);
      await expect(Promise.race([backend.mdns('_wled._tcp', 100), Promise.resolve('pending')])).resolves.toBe('pending');
    } finally {
      vi.useRealTimers();
    }
  });
});
