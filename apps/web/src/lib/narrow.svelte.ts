/** Phone layout flag. Same 900 px breakpoint the dashboard grid uses; jsdom (no matchMedia) falls back to the window width. */
const QUERY = '(min-width: 900px)';

function compute(): boolean {
  if (typeof window.matchMedia === 'function') return !window.matchMedia(QUERY).matches;
  return window.innerWidth < 900;
}

class Viewport {
  narrow = $state(compute());
  sync = (): void => {
    this.narrow = compute();
  };
  constructor() {
    window.addEventListener('resize', this.sync);
    if (typeof window.matchMedia === 'function') window.matchMedia(QUERY).addEventListener?.('change', this.sync);
  }
}

export const viewport = new Viewport();
