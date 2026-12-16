// A reactive "now" that ticks every `stepMs` only while `running()` is true.
const systemClock = (): Date => new Date();

export function useClock(running: () => boolean, stepMs = 100, clock: () => Date = systemClock): { readonly now: Date } {
  let now = $state.raw(clock());
  $effect(() => {
    if (!running()) return;
    now = clock();
    const id = setInterval(() => {
      now = clock();
    }, stepMs);
    return () => clearInterval(id);
  });
  return {
    get now() {
      return now;
    },
  };
}
