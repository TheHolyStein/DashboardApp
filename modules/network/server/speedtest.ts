import type { HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';

/** The host caps one response at 20 MB. */
const HOST_MAX_BYTES = 20_000_000;

export function speedBytes(maxMb: number): number {
  return Math.min(Math.round(maxMb * 1_000_000), HOST_MAX_BYTES);
}

/** Downloads at most `maxMb` from speed.cloudflare.com; returns Mbit/s. Throws DashError('upstream') when the host refuses. */
export async function runSpeedtest(host: HostServices, signal: AbortSignal, maxMb: number): Promise<number> {
  const bytes = speedBytes(maxMb);
  const started = host.now().getTime();
  const res = await abortable(
    signal,
    host.http.fetch<Uint8Array>(`https://speed.cloudflare.com/__down?bytes=${bytes}`, {
      as: 'buffer',
      timeoutMs: 30_000,
      maxBytes: bytes,
    }),
  );
  const seconds = Math.max(0.001, (host.now().getTime() - started) / 1000);
  return Math.round(((res.data.byteLength * 8) / 1e6 / seconds) * 100) / 100;
}
