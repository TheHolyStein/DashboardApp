<script lang="ts">
  // Digital time above the day of the year, counted in sols.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';

  let { now, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const text = $derived(wall.text(hour12));
  const pad = (n: number): string => String(n).padStart(2, '0');
</script>

<div class="stardate">
  <time datetime={now.toISOString()}>{text}</time>
  <span class="sol">SOL {String(wall.dayOfYear).padStart(3, '0')}{#if showSeconds}<span class="sec"> +{pad(wall.s)}</span>{/if}</span>
  {#if label}<span class="label">{label}</span>{/if}
</div>

<style>
  .stardate { display: grid; place-content: center; justify-items: center; width: 100%; height: 100%; container-type: size; font-family: var(--db-font-display); color: var(--db-fg); }
  time { font-size: clamp(1.1rem, min(17cqw, 55cqh), 6rem); font-weight: 700; line-height: 1.1; white-space: nowrap; }
  :global(:root[data-mode='night']) time { text-shadow: 0 0 12px color-mix(in srgb, var(--db-accent) 70%, transparent); }
  .sol { font-size: clamp(0.7rem, min(7cqw, 18cqh), 1.6rem); letter-spacing: 0.24em; color: var(--db-accent); white-space: nowrap; }
  .label { font-family: var(--db-font-body); font-size: 0.8rem; color: var(--db-muted); }
</style>
