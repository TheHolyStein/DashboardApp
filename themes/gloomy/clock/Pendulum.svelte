<script lang="ts">
  // A wall clock with bare ticks and a pendulum, which hangs still at calm intensity and under reduced motion.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';

  let { now, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const swings = typeof matchMedia !== 'function' || !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ticks = Array.from({ length: 60 }, (_, i) => i);
</script>

<div class="pendulum">
  <svg viewBox="-50 -50 100 146" role="img" aria-label={`${label ? `${label}, ` : ''}${wall.text(hour12)}`}>
    <path class="case" d="M-30 44V92H30V44" />
    <g data-pendulum class:swings>
      <line class="rod" x1="0" y1="30" x2="0" y2="74" />
      <circle class="bob" cy="78" r="7" />
      <path class="shade" d="M1.5 73.5v9M3.5 74.5v7" />
    </g>
    <circle class="dial" r="47" />
    <circle class="rim" r="43.5" />
    {#each ticks as i (i)}<line class="tick" class:major={i % 5 === 0} x1="0" y1="-41" x2="0" y2={i % 15 === 0 ? -32 : i % 5 === 0 ? -36 : -39.5} transform={`rotate(${i * 6})`} />{/each}
    <path class="hand" data-hand="hour" d="M-1.6 6L-1 -18L0 -26L1 -18L1.6 6z" transform={`rotate(${((wall.h % 12) + wall.m / 60) * 30})`} />
    <path class="hand" data-hand="minute" d="M-1.1 8L-.6 -28L0 -39L.6 -28L1.1 8z" transform={`rotate(${wall.m * 6})`} />
    {#if showSeconds}<line class="second" data-hand="second" x1="0" y1="10" x2="0" y2="-38" transform={`rotate(${wall.s * 6})`} />{/if}
    <circle class="hand" r="2" />
  </svg>
  {#if label}<span class="label">{label}</span>{/if}
</div>

<style>
  .pendulum { display: flex; flex-direction: column; align-items: center; width: 100%; height: 100%; min-height: 0; }
  svg { flex: 1; width: 100%; min-height: 0; }
  .dial { fill: var(--db-surface); stroke: var(--db-fg); stroke-width: 1; }
  .rim, .case { fill: none; stroke: var(--db-muted); stroke-width: 0.5; }
  .tick { stroke: var(--db-muted); stroke-width: 0.6; }
  .major { stroke: var(--db-fg); stroke-width: 1; }
  .hand { fill: var(--db-fg); }
  .second { stroke: var(--db-accent); stroke-width: 0.7; }
  .rod { stroke: var(--db-muted); stroke-width: 1; }
  .bob { fill: var(--db-surface-2); stroke: var(--db-fg); stroke-width: 0.8; }
  .shade { stroke: var(--db-muted); stroke-width: 0.6; }
  .label { font-size: 0.85rem; color: var(--db-muted); }
  .swings { transform-origin: 0 0; animation: swing 2s ease-in-out infinite alternate; }
  :global(:root:not([data-intensity='full'])) .swings { animation: none; }
  @keyframes swing { from { transform: rotate(-9deg); } to { transform: rotate(9deg); } }
  @media (prefers-reduced-motion: reduce) { .swings { animation: none; } }
</style>
