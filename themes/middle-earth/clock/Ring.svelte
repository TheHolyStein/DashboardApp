<script lang="ts">
  // A golden ring, the time in its heart; abstract flowing marks round it that glow faintly at night. A bead of light runs round it with the seconds.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';
  import { GLYPHS, glyphPath, minuteDeg } from './ring.js';

  let { now, mode, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const hour = $derived(hour12 ? (wall.h % 12 === 0 ? 12 : wall.h % 12) : wall.h);
  const text = $derived(`${String(hour).padStart(2, '0')}:${String(wall.m).padStart(2, '0')}`);
  const spoken = $derived(wall.text(hour12));
  const marks = Array.from({ length: GLYPHS }, (_, i) => ({ i, d: glyphPath(i), deg: (i * 360) / GLYPHS }));
  const arc = $derived(minuteDeg(wall.m, wall.s, showSeconds) / 360);
  const sec = $derived(wall.s * 6);
  const uid = `ring-${Math.random().toString(36).slice(2, 8)}`;
</script>

<div class="ring" class:night={mode === 'night'}>
  <svg viewBox="-50 -50 100 100" role="img" aria-label={`${label ? `${label}, ` : ''}${spoken}`}>
    <defs>
      <linearGradient id={uid} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" class="hi" />
        <stop offset="0.55" class="lo" />
        <stop offset="1" class="hi" />
      </linearGradient>
    </defs>
    <g class="glyphs" aria-hidden="true">
      {#each marks as m (m.i)}<path d={m.d} transform={`rotate(${m.deg})`} />{/each}
    </g>
    <circle class="halo" r="30" />
    <circle class="band" r="30" stroke={`url(#${uid})`} />
    <circle class="hair" r="27.2" />
    <circle class="hair" r="32.8" />
    <circle class="minutes" r="27.2" pathLength="1" stroke-dasharray={`${arc} 1`} transform="rotate(-90)" data-arc={arc.toFixed(3)} />
    {#if showSeconds}<circle class="bead" r="1.9" cy="-30" transform={`rotate(${sec})`} data-bead={sec} />{/if}
    <text class="time" y={hour12 ? 1 : 3.5} data-time>{text}</text>
    {#if hour12}<text class="ampm" y="9.5">{wall.h < 12 ? 'AM' : 'PM'}</text>{/if}
  </svg>
  {#if label}<span class="label">{label}</span>{/if}
</div>

<style>
  .ring {
    --hi: #d4a335;
    --lo: #8a5a10;
    --glow: transparent;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    height: 100%;
    min-height: 0;
  }
  .night { --hi: #f3d983; --lo: #b78628; --glow: rgba(226, 184, 88, 0.6); }
  svg { flex: 1; width: 100%; min-height: 0; }
  .hi { stop-color: var(--hi); }
  .lo { stop-color: var(--lo); }
  circle { fill: none; }
  .band { stroke-width: 4.2; }
  .halo { stroke: var(--glow); stroke-width: 6; opacity: 0.5; }
  .hair { stroke: var(--db-border-color); stroke-width: 0.5; }
  .minutes { stroke: var(--db-accent); stroke-width: 1.3; stroke-linecap: round; }
  .bead { fill: var(--db-accent-2); stroke: var(--db-surface); stroke-width: 0.6; }
  .glyphs path { fill: none; stroke: var(--db-muted); stroke-width: 0.8; stroke-linecap: round; opacity: 0.85; }
  .night .glyphs { filter: drop-shadow(0 0 1.2px rgba(226, 184, 88, 0.8)); animation: glow 7s ease-in-out infinite; }
  .night .glyphs path { stroke: #e2b858; opacity: 0.75; }
  .time { font: 400 13.5px var(--db-font-display); fill: var(--db-fg); text-anchor: middle; letter-spacing: 0.04em; font-variant-numeric: tabular-nums; }
  .ampm { font: 400 4.6px var(--db-font-body); fill: var(--db-muted); text-anchor: middle; letter-spacing: 0.2em; }
  .label { color: var(--db-muted); font-size: 0.85rem; }
  @keyframes glow { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) {
    .night .glyphs { animation: none; }
  }
</style>
