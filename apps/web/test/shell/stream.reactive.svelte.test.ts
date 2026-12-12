import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { FakeEventSource, makeStream, snap } from './streamHelpers.js';

describe('stream snapshots reactivity', () => {
  it('replaces the record immutably and keeps readers reactive (events and in-place writes through the view)', () => {
    const { s } = makeStream();
    s.connect();
    FakeEventSource.last.emit(snap('a', { n: 1 }));
    const first = s.snapshots['a'];
    const seen: unknown[] = [];
    const stop = $effect.root(() => {
      $effect(() => {
        seen.push(s.snapshots['a']?.data);
      });
    });
    flushSync();
    FakeEventSource.last.emit(snap('a', { n: 2 }));
    flushSync();
    s.snapshots['a'] = { ...first!, data: { n: 3 } };
    flushSync();
    delete s.snapshots['a'];
    flushSync();
    stop();
    expect(seen).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }, undefined]);
    expect(first?.data).toEqual({ n: 1 });
  });
});
