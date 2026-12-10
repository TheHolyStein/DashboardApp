<script lang="ts">
  // The clock of a tower: a ring of numerals and one pair of ornate hands.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';
  import { HOURS } from './roman.js';

  let { now, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const minutes = Array.from({ length: 60 }, (_, i) => i * 6);
</script>

<div class="tower">
  <svg viewBox="-50 -50 100 100" role="img" aria-label={`${label ? `${label}, ` : ''}${wall.text(hour12)}`}>
    <circle class="ring" r="47.5" />
    <circle class="line" r="44" />
    <circle class="inner" r="28" />
    {#each minutes as deg (deg)}<line class="line" x1="0" y1="-47" x2="0" y2="-44" transform={`rotate(${deg})`} />{/each}
    {#each HOURS as hour, i (hour)}<text y="-31.5" transform={`rotate(${i * 30})`}>{hour}</text>{/each}
    <path class="rose" d="M0 -14L3 -3L14 0L3 3L0 14L-3 3L-14 0L-3 -3z" />
    <path class="hand" data-hand="hour" d="M-1.6 7L-1.2 -12C-5 -14 -4 -19 0 -19C4 -19 5 -14 1.2 -12L1.6 7zM-1.2 -18L0 -27L1.2 -18z" transform={`rotate(${((wall.h % 12) + wall.m / 60) * 30})`} />
    <path class="hand" data-hand="minute" d="M-1.2 9L-.9 -28C-3 -30 -2 -33 0 -33C2 -33 3 -30 .9 -28L1.2 9zM-1 -32L0 -43L1 -32z" transform={`rotate(${wall.m * 6})`} />
    {#if showSeconds}<circle class="second" data-hand="second" cy="-45.5" r="1.8" transform={`rotate(${wall.s * 6})`} />{/if}
    <circle class="pin" r="2.6" />
  </svg>
  {#if label}<span class="label">{label}</span>{/if}
</div>

<style>
  .tower { display: flex; flex-direction: column; align-items: center; width: 100%; height: 100%; min-height: 0; }
  svg { flex: 1; width: 100%; min-height: 0; }
  .ring { fill: var(--db-surface-2); stroke: var(--db-border-color); stroke-width: 3; }
  .line { fill: none; stroke: var(--db-border-color); stroke-width: 0.6; }
  .inner { fill: var(--db-surface); stroke: var(--db-border-color); stroke-width: 0.8; }
  .rose { fill: var(--db-accent); opacity: 0.35; }
  .hand { fill: var(--db-fg); stroke: var(--db-surface); stroke-width: 0.5; paint-order: stroke; }
  .second, .pin { fill: var(--db-accent); }
  text { font: 10px var(--db-font-display); text-anchor: middle; fill: var(--db-fg); }
  .label { font-size: 0.85rem; color: var(--db-muted); }
</style>
