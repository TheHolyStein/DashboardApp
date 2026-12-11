import { untrack } from 'svelte';
import type { ModuleApi } from '@dash/contract';
import type { BoardState, Patch, Snapshot } from '../manifest.js';
import { patchBoard, type Target } from './model.js';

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

export type Optimistic = ReturnType<typeof createOptimistic>;

/**
 * Shows `patch` on the target's boards at once and sends it. Returns false when a board did not take it
 * (its guess is reverted then). Never throws: a svelte:boundary does not catch async errors.
 */
export async function sendPatch(opt: Optimistic, api: ModuleApi, target: Target, patch: Patch): Promise<boolean> {
  const token = opt.apply(target.boardIds, patch);
  try {
    const res = await api.post<{ ok: string[]; failed: string[] }>('/apply', { target: target.id, patch });
    opt.settle(res.ok, token);
    if (res.failed.length === 0) return true;
    opt.revert(res.failed, token);
    return false;
  } catch {
    opt.revert(target.boardIds, token);
    return false;
  }
}
