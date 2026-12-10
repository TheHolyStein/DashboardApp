<script lang="ts">
  // Large thin digits; the colon fades in and out with the seconds, unless motion is unwanted.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';

  let { now, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const parts = $derived(wall.text(hour12).split(':'));
</script>

<div class="mourning">
  <time datetime={now.toISOString()}>{parts[0]}<span class="colon">:</span>{parts[1]}</time>
  {#if showSeconds}<span class="sec">{String(wall.s).padStart(2, '0')}</span>{/if}
  {#if label}<span class="label">{label}</span>{/if}
</div>

<style>
  .mourning { display: grid; place-content: center; justify-items: center; width: 100%; height: 100%; container-type: size; font-family: var(--db-font-display); color: var(--db-fg); line-height: 1; }
  time { font-size: clamp(1.4rem, min(26cqw, 74cqh), 9rem); font-weight: 400; font-variant-numeric: lining-nums tabular-nums; white-space: nowrap; }
  .colon { animation: breathe 2s ease-in-out infinite; }
  :global(:root:not([data-intensity='full'])) .colon { animation: none; }
  .sec { font-size: clamp(0.7rem, 14cqh, 1.2rem); letter-spacing: 0.2em; color: var(--db-muted); font-variant-numeric: lining-nums tabular-nums; }
  .label { font-size: 0.85rem; color: var(--db-muted); }
  @keyframes breathe { 50% { opacity: 0.15; } }
  @media (prefers-reduced-motion: reduce) { .colon { animation: none; } }
</style>
