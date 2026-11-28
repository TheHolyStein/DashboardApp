import type { HostServices } from '@dash/contract';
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
  try {
    const res = await abortable(
      signal,
      host.http.fetch(target.url, {
        method: 'GET',
        as: 'text',
        timeoutMs: 5000,
        maxBytes: 65536,
        rule: target.kind === 'lan' ? 'lanDevice' : 'publicUrl',
      }),
    );
    if (!statusMatches(res.status, target.expectStatus)) return { ok: false, ms: null };
    return { ok: true, ms: Math.max(0, host.now().getTime() - started) };
  } catch (err) {
    if (signal.aborted) throw err;
    return { ok: false, ms: null };
  }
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
