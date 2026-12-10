/** A reactive `now`, replaced on each second or minute boundary and paused while the page is hidden. Call during initialisation. */
export function useNow(seconds: () => boolean): { readonly now: Date } {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- never mutated; replaced as a whole
  let now = $state.raw(new Date());
  $effect(() => {
    const step = seconds() ? 1000 : 60_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = (): void => {
      clearTimeout(timer);
      if (document.hidden) return;
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- as above
      const current = new Date(); // a local: reading `now` here would make the effect depend on itself
      now = current;
      timer = setTimeout(sync, step - (current.getTime() % step));
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  });
  return {
    get now() {
      return now;
    },
  };
}
