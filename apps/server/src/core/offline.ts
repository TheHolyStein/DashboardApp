// Whether the house has internet, as reported by the network monitor (set by the `offline-quiet` link).
// Shared by snapshots ("offline since"), Web Push (sends are skipped) and the clients (`core:offline`).
export interface OfflineState {
  /** ISO time since when the internet is down, or null while online. */
  since(): string | null;
  /** Sets (ISO time) or clears (null) the flag. `onChange` runs only when the value changed. */
  set(since: string | null): void;
}

export function createOfflineState(onChange: (since: string | null) => void): OfflineState {
  let current: string | null = null;
  return {
    since: () => current,
    set(since) {
      if (since === current) return;
      current = since;
      onChange(since);
    },
  };
}
