import { describe, expect, it, vi } from 'vitest';
import { watchRevocations } from '../../src/lib/revocation.js';

function make() {
  let handler: ((e: { type: 'revoked'; moduleId: string }) => void) | null = null;
  const calls: string[] = [];
  const unsub = vi.fn();
  const stop = watchRevocations({
    stream: { on: (_t, fn) => ((handler = fn), unsub) },
    session: { refresh: () => Promise.resolve(void calls.push('session')) },
    pages: { reload: () => Promise.resolve(void calls.push('pages')) },
  });
  return { emit: () => handler?.({ type: 'revoked', moduleId: 'todo' }), calls, stop, unsub };
}

describe('watchRevocations', () => {
  it('refreshes the session, then reloads pages, on revoked', async () => {
    const e = make();
    e.emit();
    await vi.waitFor(() => expect(e.calls).toEqual(['session', 'pages']));
  });
  it('a burst runs once more at most', async () => {
    const e = make();
    e.emit();
    e.emit();
    e.emit();
    await vi.waitFor(() => expect(e.calls).toEqual(['session', 'pages', 'session', 'pages']));
  });
  it('returns the unsubscribe', () => {
    const e = make();
    e.stop();
    expect(e.unsub).toHaveBeenCalled();
  });
});
