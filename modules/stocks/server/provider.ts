import type { HostServices } from '@dash/contract';
import type { Range } from '../manifest.js';

export interface Quote {
  price: number;
  prevClose: number;
  /** ISO time of the quote. */
  at: string;
  currency: string | null;
}

/** `signal` (last argument, optional) stops a wait in the rate limiter. */
export interface QuoteProvider {
  quote(host: HostServices, symbol: string, signal?: AbortSignal): Promise<Quote>;
  history(host: HostServices, symbol: string, range: Range, signal?: AbortSignal): Promise<Array<[number, number]>>;
  search(host: HostServices, q: string, signal?: AbortSignal): Promise<Array<{ symbol: string; name: string }>>;
}

export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export interface Limiter {
  acquire(signal?: AbortSignal): Promise<void>;
}

export const MAX_PER_MINUTE = 30;
export const MIN_GAP_MS = 500;

/** Real timer, ends early (rejecting) when `signal` aborts. */
export const realSleep: Sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('aborted'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/**
 * Queues requests: at least `minGapMs` between two starts and at most `perMinute` starts in any 60 s window. The slot is
 * reserved synchronously, so concurrent callers queue in order. `now` is a monotonic millisecond clock (not wall time).
 */
export function createLimiter(opts: { now: () => number; sleep: Sleep; perMinute?: number; minGapMs?: number }): Limiter {
  const perMinute = opts.perMinute ?? MAX_PER_MINUTE;
  const gap = opts.minGapMs ?? MIN_GAP_MS;
  const starts: number[] = [];
  return {
    async acquire(signal) {
      const now = opts.now();
      const prev = starts.at(-1) ?? Number.NEGATIVE_INFINITY;
      const windowStart = starts.length >= perMinute ? (starts[starts.length - perMinute] ?? 0) + 60_000 : Number.NEGATIVE_INFINITY;
      const start = Math.max(now, prev + gap, windowStart);
      starts.push(start);
      if (starts.length > perMinute) starts.shift();
      if (start > now) await opts.sleep(start - now, signal);
    },
  };
}
