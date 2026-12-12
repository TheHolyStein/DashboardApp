<script lang="ts">
  // A map compass: the dial is a rose with its four cardinal points in red ink; the hands are drawn like pen-and-ink pointers.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';

  let { now, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const hourDeg = $derived(((wall.h % 12) + wall.m / 60) * 30);
  const minuteDeg = $derived((wall.m + (showSeconds ? wall.s / 60 : 0)) * 6);
  const secondDeg = $derived(wall.s * 6);
  const ticks = Array.from({ length: 60 }, (_, i) => i);
  const points = [0, 90, 180, 270];
</script>

<div class="compass">
  <svg viewBox="-50 -50 100 100" role="img" aria-label={`${label ? `${label}, ` : ''}${wall.text(hour12)}`}>
    <circle class="rim" r="47.5" />
    <circle class="rim thin" r="44.5" />
    <circle class="rim thin" r="30" />
    <!-- Faint eight-pointed rose behind the hands. -->
    <path class="rose" d="M0 -41L5 -5L41 0L5 5L0 41L-5 5L-41 0L-5 -5z" />
    <path class="rose minor" d="M-29 -29L-3.5 -3.5M29 -29L3.5 -3.5M29 29L3.5 3.5M-29 29L-3.5 3.5" />
    {#each ticks as i (i)}<line class={['tick', i % 5 === 0 && 'hour']} x1="0" y1={i % 5 === 0 ? -42.5 : -43.5} x2="0" y2="-44.5" transform={`rotate(${i * 6})`} />{/each}
    {#each points as deg (deg)}<path class="point" d="M0 -41.8L2.2 -37.6L0 -33.4L-2.2 -37.6z" transform={`rotate(${deg})`} />{/each}
    <g class="hand hour" transform={`rotate(${hourDeg})`} data-hand="hour" data-deg={hourDeg.toFixed(1)}>
      <path d="M0 4L-2.6 -2L0 -22L2.6 -2z" />
    </g>
    <g class="hand minute" transform={`rotate(${minuteDeg})`} data-hand="minute" data-deg={minuteDeg.toFixed(1)}>
      <path d="M0 5L-1.6 0L0 -36L1.6 0z" />
      <circle cy="-27" r="1.5" class="eye" />
    </g>
    {#if showSeconds}
      <g class="hand second" transform={`rotate(${secondDeg})`} data-hand="second" data-deg={secondDeg}>
        <path d="M0 8V-38" />
        <circle cy="-38" r="1.8" />
      </g>
    {/if}
    <circle class="cap" r="2.6" />
  </svg>
  {#if label}<span class="label">{label}</span>{/if}
</div>

<style>
  .compass { display: flex; flex-direction: column; align-items: center; width: 100%; height: 100%; min-height: 0; }
  svg { flex: 1; width: 100%; min-height: 0; }
  circle { fill: none; }
  .rim { stroke: var(--db-fg); stroke-width: 1; }
  .thin { stroke: var(--db-border-color); stroke-width: 0.5; }
  .rose { fill: var(--db-accent); opacity: 0.14; stroke: none; }
  .minor { fill: none; stroke: var(--db-muted); stroke-width: 0.5; opacity: 0.6; }
  .tick { stroke: var(--db-muted); stroke-width: 0.5; }
  .tick.hour { stroke: var(--db-fg); stroke-width: 1; }
  .point { fill: var(--db-accent); stroke: var(--db-fg); stroke-width: 0.4; }
  .hand path { fill: var(--db-fg); stroke: var(--db-surface); stroke-width: 0.5; stroke-linejoin: round; }
  .hour path { fill: var(--db-accent); stroke: var(--db-fg); stroke-width: 0.7; }
  .eye { fill: var(--db-surface); stroke: var(--db-fg); stroke-width: 0.5; }
  .second path { fill: none; stroke: var(--db-accent-2); stroke-width: 0.8; stroke-linecap: round; }
  .second circle { fill: var(--db-accent-2); }
  .cap { fill: var(--db-surface); stroke: var(--db-fg); stroke-width: 1; }
  .label { color: var(--db-muted); font-size: 0.85rem; }
</style>
