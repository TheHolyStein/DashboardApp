import { untrack } from 'svelte';

/** Rises whenever the active locale's strings change, so every `t()` read in a template or `$derived` re-runs. */
export const localeTick = $state({ n: 0 });

/** Safe to call inside an effect: it does not make the caller depend on the counter. */
export function bumpLocaleTick(): void {
  localeTick.n = untrack(() => localeTick.n) + 1;
}
