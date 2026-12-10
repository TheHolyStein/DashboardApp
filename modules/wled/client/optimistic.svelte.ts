import { untrack } from 'svelte';
import type { BoardState, Patch, Snapshot } from '../manifest.js';
import { patchBoard } from './model.js';

interface Entry {
  patch: Patch;
  seq: number;
  settled: boolean;
}

/**
 * Optimistic board changes on top of the latest snapshot. A change shows at once; once its request has succeeded it
 * is dropped when the next snapshot arrives (which then carries the real state); a failed one is dropped immediately.
 * Create it while a component initialises (it registers an effect).
 */
export function createOptimistic(getData: () => Snapshot | undefined) {
  let entries = $state.raw<Readonly<Record<string, Entry>>>({});
  let seq = 0;

  $effect(() => {
    getData(); // a new snapshot reconciles every change whose request is done
    untrack(() => {
      const next = Object.fromEntries(Object.entries(entries).filter(([, e]) => !e.settled));
      if (Object.keys(next).length !== Object.keys(entries).length) entries = next;
    });
  });

  const view = $derived.by((): Snapshot | undefined => {
    const data = getData();
    if (!data || Object.keys(entries).length === 0) return data;
    const boards: BoardState[] = data.boards.map((b) => {
      const e = entries[b.id];
      return e ? patchBoard(b, e.patch) : b;
    });
    return { ...data, boards };
  });

  return {
    get view() {
      return view;
    },
    /** Shows `patch` on these boards now; returns a token for `settle`/`revert`. */
    apply(ids: readonly string[], patch: Patch): number {
      const token = ++seq;
      const next = { ...entries };
      for (const id of ids) next[id] = { patch: { ...next[id]?.patch, ...patch }, seq: token, settled: false };
      entries = next;
      return token;
    },
    /** The request succeeded for these boards: the next snapshot replaces the guess. */
    settle(ids: readonly string[], token: number): void {
      const next = { ...entries };
      for (const id of ids) {
        const e = next[id];
        if (e && e.seq === token) next[id] = { ...e, settled: true };
      }
      entries = next;
    },
    /** The request failed for these boards: show the real state again (unless a newer change replaced the guess). */
    revert(ids: readonly string[], token: number): void {
      const next = { ...entries };
      for (const id of ids) if (next[id]?.seq === token) delete next[id];
      entries = next;
    },
  };
}
