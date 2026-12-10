<script lang="ts">
  import { onDestroy } from 'svelte';
  import { debounce, SLIDER_DEBOUNCE_MS } from './debounce.js';

  // The thumb follows the finger at once; the request goes out 150 ms after the last movement.
  let { value, label, disabled = false, onchange }: { value: number; label: string; disabled?: boolean; onchange: (bri: number) => void } = $props();

  let draft = $state<number | null>(null);
  const send = debounce((v: number) => {
    draft = null;
    onchange(v);
  }, SLIDER_DEBOUNCE_MS);
  onDestroy(() => send.cancel());

  const shown = $derived(draft ?? value);
</script>

<label class="bri">
  <span class="label">{label}</span>
  <input
    type="range"
    min="1"
    max="255"
    step="1"
    value={shown}
    {disabled}
    data-edit
    oninput={(e) => {
      const v = Number(e.currentTarget.value);
      draft = v;
      send(v);
    }}
  />
  <span class="pct" data-value>{Math.round((shown / 255) * 100)}%</span>
</label>

<style>
  .bri { display: flex; align-items: center; gap: 0.5rem; min-width: 0; }
  .label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  input { flex: 1; min-width: 0; accent-color: var(--db-accent); }
  input:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 2px; }
  .pct { min-width: 3ch; text-align: end; color: var(--db-muted); font-variant-numeric: tabular-nums; }
</style>
