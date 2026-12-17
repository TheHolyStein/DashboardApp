// A reactive "now" in epoch ms that ticks every 30 s; the stats decay slowly, so no faster tick is needed.
const systemClock = (): number => new Date().getTime();

export function useClock(clock: () => number = systemClock): { readonly now: number } {
  let now = $state(clock());
  $effect(() => {
    now = clock();
    const id = setInterval(() => {
      now = clock();
    }, 30_000);
    return () => clearInterval(id);
  });
  return {
    get now() {
      return now;
    },
  };
}
