<script lang="ts">
  // Analogue: hour, minute and second are bodies travelling on their own orbits around a star.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';

  let { now, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const bodies = $derived([
    { id: 'hour', ring: 20, size: 4.5, deg: ((wall.h % 12) + wall.m / 60) * 30 },
    { id: 'minute', ring: 31, size: 3, deg: (wall.m + (showSeconds ? wall.s / 60 : 0)) * 6 },
    ...(showSeconds ? [{ id: 'second', ring: 41, size: 1.6, deg: wall.s * 6 }] : []),
  ]);
  const marks = Array.from({ length: 12 }, (_, i) => i * 30);
</script>

<div class="orbit">
  <svg viewBox="-50 -50 100 100" role="img" aria-label={`${label ? `${label}, ` : ''}${wall.text(hour12)}`}>
    {#each marks as deg (deg)}<line class="mark" x1="0" y1={deg % 90 === 0 ? -44 : -46} x2="0" y2="-48.5" transform={`rotate(${deg})`} />{/each}
    <circle class="star" r="4" />
    {#each bodies as b (b.id)}
      <circle class="ring" r={b.ring} />
      <g transform={`rotate(${b.deg})`} data-body={b.id}>
        <path class="trail" d={`M0 ${-b.ring}A${b.ring} ${b.ring} 0 0 0 ${-b.ring * Math.sin(0.7)} ${-b.ring * Math.cos(0.7)}`} />
        <circle class={b.id} cy={-b.ring} r={b.size} />
      </g>
    {/each}
  </svg>
  {#if label}<span class="label">{label}</span>{/if}
</div>

<style>
  .orbit { display: flex; flex-direction: column; align-items: center; width: 100%; height: 100%; min-height: 0; }
  svg { flex: 1; width: 100%; min-height: 0; }
  .mark { stroke: var(--db-muted); stroke-width: 1; }
  .ring { fill: none; stroke: var(--db-border-color); stroke-width: 0.5; }
  .trail { fill: none; stroke: var(--db-accent); stroke-width: 1; opacity: 0.6; }
  .star { fill: var(--db-warn); }
  .hour { fill: var(--db-accent); }
  .minute { fill: var(--db-fg); }
  .second { fill: var(--db-accent-2); }
  .label { color: var(--db-muted); font-size: 0.8rem; }
</style>
