import { DashError, type HostServices } from '@dash/contract';
import { PROBE_HOSTS } from '../manifest.js';
import type { Sys } from './sys.js';

/** 3 consecutive failures decide offline, 2 consecutive successes decide online; anything else changes nothing. History is oldest first. */
export function decideOnline(history: boolean[]): boolean | 'unchanged' {
  const n = history.length;
  if (n >= 3 && history.slice(-3).every((ok) => !ok)) return false;
  if (n >= 2 && history.slice(-2).every(Boolean)) return true;
  return 'unchanged';
}

const IFACE_RE = /^[A-Za-z0-9_.:-]{1,15}$/;

/** Default route from `/proc/net/route` text: the interface and gateway IPv4 (little-endian hex in the file). */
export function parseDefaultRoute(text: string): { iface: string; gateway: string } | null {
  for (const line of text.split('\n').slice(1)) {
    const [iface, dest, gw, flags] = line.trim().split(/\s+/);
    if (!iface || dest !== '00000000' || !gw || !IFACE_RE.test(iface)) continue;
    if ((Number.parseInt(flags ?? '0', 16) & 0x3) !== 0x3) continue; // RTF_UP | RTF_GATEWAY
    const n = Number.parseInt(gw, 16);
    if (!Number.isFinite(n) || n === 0) continue;
    return { iface, gateway: [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255].join('.') };
  }
  return null;
}

const WRAP32 = 2 ** 32;
const WRAP64 = 2 ** 64;

/** Bytes between two counter readings; a smaller reading means the counter wrapped (32-bit when the old value fits in 32 bits). */
export function counterDelta(prev: number, cur: number): number {
  if (cur >= prev) return cur - prev;
  return prev < WRAP32 ? cur + WRAP32 - prev : cur + WRAP64 - prev;
}

export interface CounterReading {
  rx: number;
  tx: number;
  atMs: number;
}

/** Mbit/s between two readings, or null when no time has passed. */
export function throughput(prev: CounterReading, cur: CounterReading): { down: number; up: number } | null {
  const seconds = (cur.atMs - prev.atMs) / 1000;
  if (seconds <= 0) return null;
  const mbit = (a: number, b: number): number => Math.round(((counterDelta(a, b) * 8) / 1e6 / seconds) * 100) / 100;
  return { down: mbit(prev.rx, cur.rx), up: mbit(prev.tx, cur.tx) };
}

export async function readCounters(sys: Sys, iface: string, atMs: number): Promise<CounterReading | null> {
  if (!IFACE_RE.test(iface)) return null;
  const [rx, tx] = await Promise.all(
    ['rx_bytes', 'tx_bytes'].map(async (f) => Number((await sys.readText(`/sys/class/net/${iface}/statistics/${f}`))?.trim())),
  );
  if (rx === undefined || tx === undefined || !Number.isFinite(rx) || !Number.isFinite(tx)) return null;
  return { rx, tx, atMs };
}

/** Targets the manifest's outbound rules allow; anything else would be refused by the host. */
export function allowedTargets(targets: string[]): string[] {
  const allowed: readonly string[] = PROBE_HOSTS;
  return targets.filter((t) => allowed.includes(t));
}

/** One HTTPS HEAD round trip through `host.http`; any answer (whatever the status) proves the path. null = no answer. */
export async function probeTarget(host: HostServices, target: string): Promise<number | null> {
  const started = host.now().getTime();
  try {
    // TODO: drop the cast once the contract's HttpOptions.method allows 'HEAD' (core task in progress).
    await host.http.fetch(`https://${target}/`, { method: 'HEAD' as 'GET', as: 'text', timeoutMs: 3000 });
  } catch (e) {
    // The server answered but the body was over the host's limit: the path works.
    if (!(e instanceof DashError && e.code === 'upstream' && /too large/i.test(e.message))) return null;
  }
  return Math.max(0, host.now().getTime() - started);
}

export interface Cycle {
  /** Average latency of the targets that answered; null when none did. */
  latencyMs: number | null;
  lossPct: number;
  ok: boolean;
}

export async function probeAll(host: HostServices, targets: string[]): Promise<Cycle> {
  if (targets.length === 0) return { latencyMs: null, lossPct: 100, ok: false };
  const times = await Promise.all(targets.map((t) => probeTarget(host, t)));
  const answered = times.filter((x): x is number => x !== null);
  const latencyMs = answered.length === 0 ? null : Math.round((answered.reduce((a, b) => a + b, 0) / answered.length) * 10) / 10;
  return { latencyMs, lossPct: Math.round(((targets.length - answered.length) / targets.length) * 1000) / 10, ok: answered.length > 0 };
}
