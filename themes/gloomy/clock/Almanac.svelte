<script lang="ts">
  // The day matters more than the minute: weekday, date and moon in large type, the time small.
  import type { ClockFaceProps } from '@dash/contract';
  import { formatDate, phaseLabel, useT, wallClock } from '@dash/ui/theme-tiles';
  import { phaseName } from './phase.js';

  let { now, size, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const t = useT();
  const locale = typeof document === 'undefined' ? 'en' : document.documentElement.lang || 'en';
  const wall = $derived(wallClock(now, timeZone));
</script>

<div class="almanac">
  <span class="time"><time datetime={now.toISOString()}>{wall.text(hour12)}</time>{#if showSeconds}<span class="sec">{` ${String(wall.s).padStart(2, '0')}`}</span>{/if}{#if label}<span class="sec">{` ${label}`}</span>{/if}</span>
  <span class="weekday">{formatDate(now, locale, timeZone, { weekday: 'long' })}</span>
  <span class="date">{formatDate(now, locale, timeZone, { month: 'long', day: 'numeric' })}</span>
  {#if size.h >= 2}<span class="moon">{phaseLabel(t, phaseName(now))}</span>{/if}
</div>

<style>
  .almanac { display: grid; place-content: center; justify-items: center; width: 100%; height: 100%; container-type: size; font-family: var(--db-font-display); color: var(--db-fg); line-height: 1.1; white-space: nowrap; }
  .time { font-size: clamp(0.75rem, min(7cqw, 15cqh), 1.4rem); letter-spacing: 0.12em; font-variant-numeric: lining-nums tabular-nums; }
  .sec { color: var(--db-muted); }
  .weekday { font-size: clamp(1rem, min(16cqw, 32cqh), 4.5rem); }
  .date { font-size: clamp(0.8rem, min(10cqw, 20cqh), 2.4rem); }
  .moon { font-size: clamp(0.75rem, min(8cqw, 15cqh), 1.6rem); color: var(--db-accent); }
</style>
