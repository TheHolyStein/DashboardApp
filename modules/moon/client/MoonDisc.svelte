<script lang="ts">
  // The lit part of the moon as an SVG. Empty `label` = decorative (hidden from assistive tech).
  import { litPath } from './disc.js';

  let { phase, southern = false, label = '' }: { phase: number; southern?: boolean; label?: string } = $props();
  const d = $derived(litPath(phase, southern));
</script>

<svg
  class="disc"
  viewBox="-1 -1 2 2"
  role={label ? 'img' : undefined}
  aria-label={label || undefined}
  aria-hidden={label ? undefined : 'true'}
  focusable="false"
>
  <circle class="dark" r="1" />
  <path class="lit" {d} />
</svg>

<style>
  .disc {
    display: block;
    width: 100%;
    height: 100%;
  }
  .dark {
    fill: var(--db-surface-2);
    stroke: var(--db-border-color, currentColor);
    stroke-width: 0.03;
  }
  .lit {
    fill: var(--db-fg);
  }
</style>
