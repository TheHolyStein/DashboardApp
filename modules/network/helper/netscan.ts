// netscan: a tiny local helper that gives the dashboard's network module what an unprivileged Node process cannot get
// itself (a fresh ARP neighbour table, mDNS answers) without raw sockets. Standalone: Node built-ins only, no imports from
// the repo, runnable as-is with Node 24 (`node netscan.ts`, which strips the types), so installing it means copying this
// one file. It listens on a unix socket, speaks newline-delimited JSON, accepts exactly two requests and never executes an
// external program.
//
//   {"op":"arp"}                                          -> {"devices":[{"ip","mac"}]}
//   {"op":"mdns","service":"_wled._tcp","timeoutMs":3000} -> {"hosts":[{"name","ip"}]}
//   anything else                                         -> {"error":"..."}
import dgram from 'node:dgram';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

export const DEFAULT_SOCKET = '/run/dashboard/netscan.sock';
export const SERVICE_RE = /^_[a-z0-9-]+\._(tcp|udp)$/;
export const MAX_TIMEOUT_MS = 5000;
export const DEFAULT_TIMEOUT_MS = 3000;
export const MAX_LINE = 512;
export const SWEEP_INTERVAL_MS = 60_000;

export type ArpDevice = { ip: string; mac: string };
export type MdnsHost = { name: string; ip: string };
export type Request = { op: 'arp' } | { op: 'mdns'; service: string; timeoutMs: number };
export type Parsed = { ok: true; request: Request } | { ok: false; error: string };

/** Validates one request line. Unknown ops, unknown fields, bad service names are all rejected. */
export function parseRequest(line: string): Parsed {
  if (line.length > MAX_LINE) return { ok: false, error: 'request too long' };
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return { ok: false, error: 'invalid json' };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'invalid request' };
  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (obj['op'] === 'arp') {
    return keys.length === 1 ? { ok: true, request: { op: 'arp' } } : { ok: false, error: 'unexpected field' };
  }
  if (obj['op'] === 'mdns') {
    if (keys.some((k) => k !== 'op' && k !== 'service' && k !== 'timeoutMs')) return { ok: false, error: 'unexpected field' };
    const service = obj['service'];
    if (typeof service !== 'string' || service.length > 64 || !SERVICE_RE.test(service)) return { ok: false, error: 'invalid service' };
    const t = obj['timeoutMs'];
    if (t !== undefined && (typeof t !== 'number' || !Number.isFinite(t))) return { ok: false, error: 'invalid timeoutMs' };
    const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(100, Math.round(t ?? DEFAULT_TIMEOUT_MS)));
    return { ok: true, request: { op: 'mdns', service, timeoutMs } };
  }
  return { ok: false, error: 'unknown op' };
}

/** Complete entries of `/proc/net/arp` (flag 0x2), lower-case MACs, no all-zero MACs. */
export function parseArpTable(text: string): ArpDevice[] {
  const out: ArpDevice[] = [];
  for (const line of text.split('\n').slice(1)) {
    const [ip, , flags, mac] = line.trim().split(/\s+/);
    if (!ip || !mac || !net.isIPv4(ip)) continue;
    if ((Number.parseInt(flags ?? '0', 16) & 0x2) === 0) continue;
    if (!/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(mac) || mac === '00:00:00:00:00:00') continue;
    out.push({ ip, mac: mac.toLowerCase() });
  }
  return out;
}

/** The 254 other addresses of the /24 around `ip`. */
export function sweepTargets(ip: string): string[] {
  const parts = ip.split('.');
  if (parts.length !== 4) return [];
  const base = parts.slice(0, 3).join('.');
  const own = parts[3];
  return Array.from({ length: 254 }, (_, i) => String(i + 1)).filter((n) => n !== own).map((n) => `${base}.${n}`);
}

// ---- mDNS wire format -------------------------------------------------------------------------------------------

/** A multicast DNS PTR query for `service` + ".local", asking for unicast replies (QU bit). */
export function buildMdnsQuery(service: string): Buffer {
  const labels = [...service.split('.'), 'local'];
  const header = Buffer.alloc(12);
  header.writeUInt16BE(1, 4); // one question
  const parts: Buffer[] = [header];
  for (const l of labels) parts.push(Buffer.from([l.length]), Buffer.from(l, 'ascii'));
  const tail = Buffer.alloc(5);
  tail.writeUInt16BE(12, 1); // PTR
  tail.writeUInt16BE(0x8001, 3); // IN, unicast response requested
  return Buffer.concat([...parts, tail]);
}

function readName(buf: Buffer, start: number): { name: string; next: number } | null {
  const labels: string[] = [];
  let pos = start;
  let next = -1;
  for (let hops = 0; hops < 64; hops++) {
    const len = buf[pos];
    if (len === undefined) return null;
    if (len === 0) return { name: labels.join('.'), next: next === -1 ? pos + 1 : next };
    if ((len & 0xc0) === 0xc0) {
      const low = buf[pos + 1];
      if (low === undefined) return null;
      if (next === -1) next = pos + 2;
      pos = ((len & 0x3f) << 8) | low;
      continue;
    }
    if (pos + 1 + len > buf.length) return null;
    labels.push(buf.toString('utf8', pos + 1, pos + 1 + len));
    pos += 1 + len;
  }
  return null;
}

/** Hosts announced by one mDNS response for `service`: instance label plus address (A record, else the sender). */
export function parseMdnsResponse(buf: Buffer, service: string, senderIp: string): MdnsHost[] {
  if (buf.length < 12) return [];
  const counts = [buf.readUInt16BE(6), buf.readUInt16BE(8), buf.readUInt16BE(10)];
  let pos = 12;
  for (let i = 0; i < buf.readUInt16BE(4); i++) {
    const q = readName(buf, pos);
    if (!q) return [];
    pos = q.next + 4;
  }
  const ptr: string[] = [];
  const srv = new Map<string, string>();
  const addr = new Map<string, string>();
  const total = counts[0]! + counts[1]! + counts[2]!;
  for (let i = 0; i < total; i++) {
    const n = readName(buf, pos);
    if (!n || n.next + 10 > buf.length) break;
    const type = buf.readUInt16BE(n.next);
    const rdlen = buf.readUInt16BE(n.next + 8);
    const rd = n.next + 10;
    if (rd + rdlen > buf.length) break;
    if (type === 12 && n.name.toLowerCase() === `${service}.local`) {
      const target = readName(buf, rd);
      if (target) ptr.push(target.name);
    } else if (type === 33 && rdlen >= 7) {
      const target = readName(buf, rd + 6);
      if (target) srv.set(n.name, target.name);
    } else if (type === 1 && rdlen === 4) {
      addr.set(n.name.toLowerCase(), [...buf.subarray(rd, rd + 4)].join('.'));
    }
    pos = rd + rdlen;
  }
  const hosts: MdnsHost[] = [];
  for (const instance of ptr) {
    const target = srv.get(instance);
    const ip = (target ? addr.get(target.toLowerCase()) : undefined) ?? senderIp;
    const name = instance.endsWith(`.${service}.local`) ? instance.slice(0, -`.${service}.local`.length) : instance;
    if (name && net.isIPv4(ip)) hosts.push({ name, ip });
  }
  return hosts;
}

// ---- request handling (testable without sockets) -----------------------------------------------------------------

export interface Backend {
  arp(): Promise<ArpDevice[]>;
  mdns(service: string, timeoutMs: number): Promise<MdnsHost[]>;
}

/** One request line in, one response object out. Never throws. */
export async function handleLine(line: string, backend: Backend): Promise<Record<string, unknown>> {
  const parsed = parseRequest(line);
  if (!parsed.ok) return { error: parsed.error };
  try {
    if (parsed.request.op === 'arp') return { devices: await backend.arp() };
    return { hosts: await backend.mdns(parsed.request.service, parsed.request.timeoutMs) };
  } catch {
    return { error: 'scan failed' };
  }
}

// ---- real backend ---------------------------------------------------------------------------------------------------

function localAddress(): string | undefined {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return undefined;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface UdpSocket {
  on(event: 'error', cb: () => void): unknown;
  on(event: 'message', cb: (msg: Buffer, rinfo: { address: string }) => void): unknown;
  bind(port: number, cb: () => void): unknown;
  send(msg: Buffer, port: number, address: string, cb?: () => void): unknown;
  close(): unknown;
}
export interface BackendDeps {
  arpPath?: string;
  socket?: () => UdpSocket;
  now?: () => number;
}
export const MAX_MDNS = 4;

export function createBackend(deps: BackendDeps = {}): Backend {
  const arpPath = deps.arpPath ?? '/proc/net/arp';
  const makeSocket = deps.socket ?? ((): UdpSocket => dgram.createSocket({ type: 'udp4', reuseAddr: true }));
  const now = deps.now ?? Date.now;
  let lastSweep = -Infinity;
  let sweeping: Promise<void> | undefined;
  let activeMdns = 0;
  const sweep = (): Promise<void> => {
    const own = localAddress();
    if (!own) return Promise.resolve();
    // A datagram to every address makes the kernel resolve it by ARP; the answers land in the neighbour table.
    return new Promise((done) => {
      const sock = dgram.createSocket('udp4');
      sock.on('error', () => undefined);
      for (const ip of sweepTargets(own)) sock.send(Buffer.alloc(1), 9, ip, () => undefined);
      void sleep(1500).then(() => {
        try {
          sock.close();
        } catch {
          // already closed
        }
        done();
      });
    });
  };
  return {
    async arp() {
      if (!sweeping && now() - lastSweep >= SWEEP_INTERVAL_MS) {
        lastSweep = now();
        sweeping = sweep().finally(() => {
          sweeping = undefined;
        });
      }
      await sweeping;
      return parseArpTable(fs.readFileSync(arpPath, 'utf8'));
    },
    mdns(service, timeoutMs) {
      if (activeMdns >= MAX_MDNS) return Promise.reject(new Error('busy'));
      activeMdns++;
      return new Promise((resolve) => {
        const found = new Map<string, MdnsHost>();
        let finished = false;
        let sock: UdpSocket | undefined;
        const timer = setTimeout(() => finish(), timeoutMs);
        // Runs from the error handler and the timer; the first call wins, so the socket is closed exactly once.
        function finish(): void {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          activeMdns--;
          try {
            sock?.close();
          } catch {
            // already closed: nothing to do
          }
          resolve([...found.values()]);
        }
        try {
          sock = makeSocket();
          sock.on('error', finish);
          sock.on('message', (msg, rinfo) => {
            for (const h of parseMdnsResponse(msg, service, rinfo.address)) found.set(`${h.name}|${h.ip}`, h);
          });
          sock.bind(0, () => {
            sock?.send(buildMdnsQuery(service), 5353, '224.0.0.251');
          });
        } catch {
          finish();
        }
      });
    },
  };
}

export const MAX_CONNECTIONS = 8;

export function serve(socketPath: string, backend: Backend): net.Server {
  const server = net.createServer((conn) => {
    let buffer = '';
    conn.setEncoding('utf8');
    conn.setTimeout(10_000, () => conn.destroy());
    conn.on('error', () => undefined);
    conn.on('data', (chunk: string) => {
      buffer += chunk;
      if (buffer.length > MAX_LINE * 4) return void conn.destroy();
      let nl = buffer.indexOf('\n');
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        void handleLine(line, backend).then((res) => conn.write(`${JSON.stringify(res)}\n`));
        nl = buffer.indexOf('\n');
      }
    });
  });
  server.maxConnections = MAX_CONNECTIONS;
  try {
    fs.unlinkSync(socketPath);
  } catch {
    // no stale socket
  }
  // The socket is created with the group-only mode directly (no window where it is wider), then umask is restored.
  const previous = process.umask(0o007);
  server.listen(socketPath, () => {
    process.umask(previous);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  serve(process.env['NETSCAN_SOCKET'] ?? DEFAULT_SOCKET, createBackend());
}
