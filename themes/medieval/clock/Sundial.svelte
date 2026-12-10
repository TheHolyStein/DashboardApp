<script lang="ts">
  // By day the shadow of a gnomon on a dial, at night a marked candle that burns down until six.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';
  import { toRoman } from './roman.js';
  import { candleLeft, shadowAngle } from './sundial.js';

  let { now, mode, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const shadow = $derived(shadowAngle(wall.h, wall.m));
  const left = $derived(candleLeft(wall.h, wall.m));
  const top = $derived(78 - left * 60);
  const hours = Array.from({ length: 15 }, (_, i) => i + 5);
  const marks = Array.from({ length: 5 }, (_, i) => 78 - (i + 1) * 10);
</script>

<div class="sundial">
  <svg viewBox="0 0 120 100" role="img" aria-label={`${label ? `${label}, ` : ''}${wall.text(hour12)}`}>
    {#if mode === 'day'}
      <path class="plate" d="M4 84A56 56 0 0 1 116 84L104 96H16z" />
      <path class="line" d="M16 84A44 44 0 0 1 104 84" />
      {#each hours as h (h)}
        <g transform={`translate(60 80) rotate(${(h - 12) * 12})`}>
          <line class="line" x1="0" y1="-14" x2="0" y2={h % 3 === 0 ? -42 : -38} />
          {#if h % 3 === 0}<text y="-46">{toRoman(h > 12 ? h - 12 : h)}</text>{/if}
        </g>
      {/each}
      {#if shadow !== null}<path class="shadow" data-shadow d="M-3 0L0 -40L3 0z" transform={`translate(60 80) rotate(${shadow * 0.8})`} />{/if}
      <path class="gnomon" d="M57 82L60 58L63 82z" />
    {:else}
      <path class="plate" d="M36 84H84L78 92H42z" />
      <rect class="wax" data-candle={left.toFixed(2)} x="50" y={top} width="20" height={80 - top} />
      {#each marks.filter((y) => y > top + 2) as y (y)}<line class="line" x1="50" x2="58" y1={y} y2={y} />{/each}
      <line class="wick" x1="60" x2="60" y1={top} y2={top - 4} />
      <path class="flame" d={`M60 ${top - 18}C66 ${top - 10} 64 ${top - 3} 60 ${top - 3}C56 ${top - 3} 54 ${top - 10} 60 ${top - 18}z`} />
    {/if}
  </svg>
  <span class="small" aria-hidden="true">{wall.text(hour12)}{showSeconds ? `:${String(wall.s).padStart(2, '0')}` : ''}{label ? ` ${label}` : ''}</span>
</div>

<style>
  .sundial { display: flex; flex-direction: column; align-items: center; width: 100%; height: 100%; min-height: 0; }
  svg { flex: 1; width: 100%; min-height: 0; overflow: visible; }
  .plate { fill: var(--db-surface-2); stroke: var(--db-border-color); stroke-width: 1.5; }
  .line { fill: none; stroke: var(--db-border-color); stroke-width: 0.8; }
  .shadow { fill: var(--db-fg); opacity: 0.75; }
  .gnomon { fill: var(--db-accent); }
  .wax { fill: #ead9ab; stroke: var(--db-border-color); }
  .wick { stroke: var(--db-fg); stroke-width: 1.2; }
  .flame { fill: #f0a63a; }
  text { font: 9px var(--db-font-display); text-anchor: middle; fill: var(--db-fg); }
  .small { font-size: 0.8rem; line-height: 1.1; color: var(--db-muted); }
</style>
