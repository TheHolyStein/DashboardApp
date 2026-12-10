<script lang="ts">
  // Hours and minutes as numerals.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';
  import { toRoman } from './roman.js';

  let { now, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const hour = $derived(hour12 ? (wall.h % 12 === 0 ? 12 : wall.h % 12) : wall.h);
  const text = $derived(`${toRoman(hour)} · ${toRoman(wall.m)}`);
</script>

<div class="roman">
  <!-- Long numerals (XXIII · XXXVIII) get smaller letters. -->
  <span class="time" role="img" aria-label={`${label ? `${label}, ` : ''}${wall.text(hour12)}`} style:--n={Math.max(7, text.length)}>{text}</span>
  {#if showSeconds}<span class="sec" aria-hidden="true">{toRoman(wall.s)}</span>{/if}
  {#if label}<span class="label">{label}</span>{/if}
</div>

<style>
  .roman { display: grid; place-content: center; justify-items: center; width: 100%; height: 100%; container-type: size; line-height: 1.1; }
  .time { font-family: var(--db-font-display); font-size: clamp(0.9rem, min(calc(125cqw / var(--n)), 62cqh), 6rem); color: var(--db-fg); white-space: nowrap; }
  .sec { font-family: var(--db-font-heading); font-size: clamp(0.7rem, 16cqh, 1.3rem); color: var(--db-accent); }
  .label { font-size: 0.85rem; color: var(--db-muted); }
</style>
