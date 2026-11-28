import { DashError, type HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';
import type { Target } from '../manifest.js';

/** Consecutive failed checks before a target counts as down. */
export const FAILS_TO_DOWN = 2;

/** `expectStatus` 0 means any status below 500. */
export function statusMatches(status: number, expectStatus: number): boolean {
  return expectStatus === 0 ? status < 500 : status === expectStatus;
}

export interface PingResult {
  ok: boolean;
  /** Round trip in ms; null when the check failed. */
  ms: number | null;
}

/**
 * One GET through the host rule that matches the target's kind. Any failure (refused, timeout, the host rejecting the address,
 * a wrong status) is a failed check, never a throw; only an abort of the job propagates.
 */
export async function pingTarget(host: HostServices, signal: AbortSignal, target: Target): Promise<PingResult> {
  const started = host.now().getTime();
  const rule = target.kind === 'lan' ? 'lanDevice' : 'publicUrl';
  // HttpOptions.method does not list 'HEAD' yet (contract change request); the host client passes the method through.
  const request = (method: 'GET' | 'HEAD') =>
    abortable(signal, host.http.fetch(target.url, { method: method as 'GET', as: 'text', timeoutMs: 5000, maxBytes: 65536, rule }));
  const done = (ok: boolean): PingResult => ({ ok, ms: ok ? Math.max(0, host.now().getTime() - started) : null });
  try {
    try {
      return done(statusMatches((await request('GET')).status, target.expectStatus));
    } catch (err) {
      if (signal.aborted || !isTooLarge(err)) throw err;
    }
    // The page is bigger than the cap, which says the server answered. Ask again without a body and judge that status;
    // a server that refuses HEAD (405/501) still answered, so it counts as up.
    const status = (await request('HEAD')).status;
    return done(status === 405 || status === 501 || statusMatches(status, target.expectStatus));
  } catch (err) {
    if (signal.aborted) throw err;
    return { ok: false, ms: null };
  }
}

/**
 * The host client throws DashError('upstream', 'Response too large') when a body exceeds `maxBytes`. It carries no
 * sub-code or details, so the message text is the only discriminator; keep this in step with apps/server/src/core/http/client.ts.
 */
export function isTooLarge(err: unknown): boolean {
  return err instanceof DashError && err.code === 'upstream' && /response too large/i.test(err.message);
}

/** What persists per target in `host.store` (key `state:<id>`), so a restart neither forgets a down target nor alerts again. */
export interface TargetState {
  up: boolean | null;
  fails: number;
  /** ISO time the current `up` value was reached. */
  since: string | null;
  /** The last check's round trip; null after a failed one. */
  ms: number | null;
}

export const emptyState = (): TargetState => ({ up: null, fails: 0, since: null, ms: null });

export function advance(
  prev: TargetState,
  result: PingResult,
  nowIso: string,
): { state: TargetState; flip: 'down' | 'up' | null } {
  if (result.ok) {
    const recovered = prev.up === false;
    const changed = prev.up !== true;
    return {
      state: { up: true, fails: 0, since: changed || prev.since === null ? nowIso : prev.since, ms: result.ms },
      flip: recovered ? 'up' : null,
    };
  }
  const fails = prev.fails + 1;
  if (fails >= FAILS_TO_DOWN && prev.up !== false) {
    return { state: { up: false, fails, since: nowIso, ms: null }, flip: 'down' };
  }
  return { state: { ...prev, fails, ms: null }, flip: null };
}
