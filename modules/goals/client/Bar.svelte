<script lang="ts">
  // Progress bar with a tick for today's expected pace. Decorative fill; the numbers are given as aria text.
  let { percent, expected, label, done }: { percent: number; expected: number; label: string; done: boolean } = $props();
  const fill = $derived(Math.max(0, Math.min(100, percent)));
  const tick = $derived(Math.max(0, Math.min(100, expected)));
</script>

<div class="bar" role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={fill}>
  <div class="fill" class:done style:width="{fill}%"></div>
  <div class="tick" style:left="{tick}%"></div>
</div>

<style>
  .bar { position: relative; height: 0.6rem; border-radius: 999px; background: var(--db-surface-2, #e6e9ee); border: 1px solid var(--db-border-color, #c9ced6); overflow: hidden; }
  .fill { height: 100%; background: var(--db-accent); }
  .fill.done { background: var(--db-fg); }
  .tick { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--db-fg); opacity: 0.6; }
  @media (prefers-reduced-motion: no-preference) { .fill { transition: width 0.3s; } }
</style>
