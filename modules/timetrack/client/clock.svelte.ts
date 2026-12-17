// A reactive "now" for the countdown. It ticks once a second only while `running()` is true, so an idle or paused
// timer does not wake the page. Call it while a component initialises (it registers an effect).

const systemClock = (): Date => new Date();

export function useClock(running: () => boolean, clock: () => Date = systemClock): { readonly now: Date } {
  let now = $state.raw(clock());

  $effect(() => {
    if (!running()) return;
    now = clock();
    const id = setInterval(() => {
      now = clock();
    }, 1000);
    return () => clearInterval(id);
  });

  return {
    get now() {
      return now;
    },
  };
}
