<script lang="ts">
  // Seven-segment digits; the seconds run along a thin arc below them.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';

  let { now, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const hour = $derived(hour12 ? (wall.h % 12 === 0 ? 12 : wall.h % 12) : wall.h);
  const digits = $derived(String(hour).padStart(2, '0') + String(wall.m).padStart(2, '0'));
  // Order: top, upper right, lower right, bottom, lower left, upper left, middle.
  const LIT = ['1111110', '0110000', '1101101', '1111001', '0110011', '1011011', '1011111', '1110000', '1111111', '1111011'];
  const SEGMENTS = [
    'M2 1h14l-2 2.5H4z', 'M17 2v13l-2.5-1.5V4.5z', 'M17 17v13l-2.5-2.5V18.5z', 'M2 31h14l-2-2.5H4z',
    'M1 17v13l2.5-2.5V18.5z', 'M1 2v13l2.5-1.5V4.5z', 'M3.5 14.75h11l1.25 1.25-1.25 1.25h-11L2.25 16z',
  ];
  const X = [0, 22, 52, 74];
</script>

<div class="segment">
  <svg viewBox="-2 -2 96 44" role="img" aria-label={`${label ? `${label}, ` : ''}${wall.text(hour12)}`} data-digits={digits}>
    {#each X as x, i (i)}
      <g transform={`translate(${x} 0)`} data-digit={digits[i]}>
        {#each SEGMENTS as d, k (k)}<path {d} class:on={LIT[Number(digits[i])]?.[k] === '1'} />{/each}
      </g>
    {/each}
    <path class="on" d="M45 9h2.5v2.5H45zM45 21h2.5v2.5H45z" />
    {#if hour12}<circle class="on" cx="46.25" cy={wall.h < 12 ? 3 : 29} r="1.25" />{/if}
    {#if showSeconds}
      <path class="track" d="M1 36Q46 42 91 36" pathLength="60" />
      <path class="arc" d="M1 36Q46 42 91 36" pathLength="60" stroke-dasharray={`${wall.s} 60`} />
    {/if}
  </svg>
  {#if label}<span class="label">{label}</span>{/if}
</div>

<style>
  .segment { display: flex; flex-direction: column; align-items: center; width: 100%; height: 100%; min-height: 0; }
  svg { flex: 1; width: 100%; min-height: 0; overflow: visible; }
  path, circle { fill: color-mix(in srgb, var(--db-fg) 7%, transparent); }
  .on { fill: var(--db-accent); }
  :global(:root[data-mode='night']) .on { filter: drop-shadow(0 0 1.5px var(--db-accent)); }
  .track, .arc { fill: none; stroke: var(--db-border-color); stroke-width: 0.8; }
  .arc { stroke: var(--db-accent-2); stroke-width: 1.4; }
  .label { color: var(--db-muted); font-size: 0.8rem; }
</style>
