// The held snapshot of a tile or detail pane: accepts newer data (props or answers), counts down once a second while
// running and plays sounds for an owner who has the tab open. Call it while a component initialises.
import { untrack } from 'svelte';
import type { ModuleApi } from '@dash/contract';
import type { Mine, Snapshot } from '../manifest.js';
import { useClock } from './clock.svelte.js';
import { chimeOnce, playTick } from './sound.js';
import { IDLE_MINE, IDLE_SNAPSHOT, accept, phaseEnded } from './timer.js';

/** Wall-clock ms for comparing with server times (the countdown display uses the clock helper). */
const wallMs = (): number => performance.timeOrigin + performance.now();

export function useLive(getData: () => Snapshot | undefined, canHear: () => boolean, getApi: () => ModuleApi) {
  let held = $state.raw<Snapshot>(untrack(() => getData() ?? IDLE_SNAPSHOT));
  // The owner's private details (label, preset name, sound) come from a caller-scoped route, never from the snapshot.
  let mine = $state.raw<Mine>(IDLE_MINE);
  const clock = useClock(() => held.endsAt !== null);

  const visible = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

  function apply(incoming: Snapshot): void {
    const prev = held;
    const next = accept(prev, incoming);
    if (next === prev) return;
    held = next;
    // Only a phase that ran to its end chimes (not skip/reset), and only in an open tab of the owner.
    if (canHear() && visible() && phaseEnded(prev, next, wallMs())) chimeOnce(`${next.epoch}:${next.rev}`, mine.sound);
  }

  $effect.pre(() => {
    const next = getData();
    untrack(() => {
      if (next) apply(next);
    });
  });

  async function loadMine(): Promise<void> {
    try {
      const m = await getApi().get<Mine>('/mine');
      if (m && m.preset && m.sound) mine = accept(mine, m);
    } catch {
      // keep the last details; the next snapshot change tries again
    }
  }
  // Read the details again whenever the owner's revision moves.
  $effect(() => {
    void held.epoch;
    void held.rev;
    untrack(() => {
      if (canHear()) void loadMine();
    });
  });

  // Optional ticking while a focus round runs.
  $effect(() => {
    if (held.phase !== 'work' || held.endsAt === null || !mine.sound.tick || !canHear()) return;
    const volume = mine.sound.volume;
    const id = setInterval(() => {
      if (visible()) playTick(volume, wallMs());
    }, 1000);
    return () => clearInterval(id);
  });

  return {
    get held(): Snapshot {
      return held;
    },
    get mine(): Mine {
      return mine;
    },
    apply,
    get nowMs(): number {
      return clock.now.getTime();
    },
  };
}
