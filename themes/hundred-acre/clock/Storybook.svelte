<script lang="ts">
  // A round on a cream page: hand-lettered numerals, hands drawn in soft pencil.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';
  import { ring, wobble } from './pen.js';

  let { now, mode, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const hourDeg = $derived(((wall.h % 12) + wall.m / 60) * 30);
  const minuteDeg = $derived((wall.m + wall.s / 60) * 6);
  const secondDeg = $derived(wall.s * 6);

  const outer = ring(0, 0, 46, 'storybook/outer', 0.6);
  const inner = ring(0, 0, 43.6, 'storybook/inner', 1);
  const numerals = Array.from({ length: 12 }, (_, i) => {
    const n = i + 1;
    const a = (n * 30 * Math.PI) / 180;
    return { n, x: Math.sin(a) * 35, y: -Math.cos(a) * 35, tilt: ((n * 7919) % 9) - 4 };
  });
  const dots = Array.from({ length: 60 }, (_, i) => i).filter((i) => i % 5 !== 0).map((i) => ({ x: Math.sin((i * 6 * Math.PI) / 180) * 41.2, y: -Math.cos((i * 6 * Math.PI) / 180) * 41.2 }));
  const hourHand = wobble([[0, 4], [0, -8], [0.3, -20]], 'storybook/hour', 0.5);
  const hourTip = wobble([[0, -20], [-3, -23], [0, -28], [3, -23], [0, -20]], 'storybook/tip', 0.3);
  const minuteHand = wobble([[0, 6], [0.4, -16], [0, -31]], 'storybook/minute', 0.5);
  const secondHand = wobble([[0, 8], [0, -34]], 'storybook/second', 0.3);
</script>

<div class="page" data-mode={mode}>
  <svg viewBox="-50 -50 100 100" role="img" aria-label={`${label ? `${label}, ` : ''}${wall.text(hour12)}`}>
    <circle class="paper" r="45" />
    <path class="ink" d={outer} />
    <path class="ink faint" d={inner} />
    {#each dots as d, i (i)}<circle class="pip" cx={d.x} cy={d.y} r="0.45" />{/each}
    {#each numerals as m (m.n)}
      <text class="num" x={m.x} y={m.y} transform={`rotate(${m.tilt} ${m.x} ${m.y})`} text-anchor="middle" dominant-baseline="central">{m.n}</text>
    {/each}
    <g transform={`rotate(${hourDeg})`} data-hand="hour"><path class="pencil" d={hourHand} /><path class="pencil" d={hourTip} /></g>
    <g transform={`rotate(${minuteDeg})`} data-hand="minute"><path class="pencil slim" d={minuteHand} /><path class="pencil ghost" d={minuteHand} transform="translate(0.7 0.4)" /></g>
    {#if showSeconds}<g transform={`rotate(${secondDeg})`} data-hand="second"><path class="second" d={secondHand} /></g>{/if}
    <circle class="boss" r="1.9" />
  </svg>
  {#if label}<span class="tag">{label}</span>{/if}
</div>

<style>
  .page { display: flex; flex-direction: column; align-items: center; width: 100%; height: 100%; min-height: 0; }
  svg { flex: 1; width: 100%; min-height: 0; }
  .paper { fill: var(--db-surface); }
  .ink { fill: none; stroke: var(--db-fg); stroke-width: 1.1; stroke-linecap: round; }
  .faint { opacity: 0.4; stroke-width: 0.6; }
  .pip { fill: var(--db-muted); }
  .num { fill: var(--db-fg); font-family: var(--db-font-display); font-size: 8.4px; }
  .pencil { fill: none; stroke: var(--db-fg); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; opacity: 0.85; }
  .pencil.slim { stroke-width: 1.4; }
  .pencil.ghost { stroke-width: 0.8; opacity: 0.4; }
  .second { fill: none; stroke: var(--db-accent-2); stroke-width: 0.8; stroke-linecap: round; }
  .boss { fill: var(--db-accent); stroke: var(--db-fg); stroke-width: 0.6; }
  .tag { color: var(--db-muted); font-size: 0.8rem; }
</style>
