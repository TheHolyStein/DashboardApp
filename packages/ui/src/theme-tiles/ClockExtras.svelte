<script lang="ts">
  // Everything the clock tile shows beside the face: date, next event and running timers.
  import type { TileProps } from '@dash/contract';
  import { formatDate, type ClockData, type ClockSettings } from './data.js';

  let { tile, now, timeZone }: { tile: TileProps<ClockData, ClockSettings>; now: Date; timeZone: string } = $props();

  const MAX_TIMERS = 2;
  const t = $derived(tile.t);
  const timers = $derived(tile.data?.timers ?? []);

  /** "in 25 min", "in 2 h", "in 3 days", "now". Minutes round up so the last minute never reads "now". */
  const countdown = $derived.by(() => {
    if (!tile.data?.nextEvent) return '';
    const minutes = Math.ceil((Date.parse(tile.data.nextEvent.start) - now.getTime()) / 60_000);
    if (Number.isNaN(minutes) || minutes <= 0) return t('m.clock.now', 'now');
    if (minutes < 60) return minutes === 1 ? t('m.clock.inMin.one', 'in 1 min') : t('m.clock.inMin.other', 'in {n} min', { n: minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours === 1 ? t('m.clock.inHour.one', 'in 1 h') : t('m.clock.inHour.other', 'in {n} h', { n: hours });
    const days = Math.floor(hours / 24);
    return days === 1 ? t('m.clock.inDay.one', 'in 1 day') : t('m.clock.inDay.other', 'in {n} days', { n: days });
  });
  function remaining(endsAt: string): string {
    const total = Math.max(0, Math.ceil((Date.parse(endsAt) - now.getTime()) / 1000));
    const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), String(total % 60).padStart(2, '0')];
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }
</script>

<div class="extras" data-part="clock-extras">
  {#if tile.settings.showDate !== false}
    <p class="date" data-value>{formatDate(now, tile.locale, timeZone, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
  {/if}
  {#if tile.settings.showNextEvent !== false && tile.data?.nextEvent}
    <p><span data-user>{tile.data.nextEvent.title}</span> <span class="quiet">{countdown}</span></p>
  {/if}
  {#each timers.slice(0, MAX_TIMERS) as timer (timer.id)}
    <p>
      {#if timer.label}<span data-user>{timer.label}</span>{:else}{t('m.clock.timer', 'Timer')}{/if}
      <span class="num" data-value>{remaining(timer.endsAt)}</span>
    </p>
  {/each}
  {#if timers.length > MAX_TIMERS}<p class="quiet">{t('m.clock.moreTimers', '+{n}', { n: timers.length - MAX_TIMERS })}</p>{/if}
</div>

<style>
  .extras { display: flex; flex-wrap: wrap; justify-content: inherit; gap: 0 1rem; font-size: 0.85rem; line-height: 1.3; }
  .extras:empty { display: none; }
  p { margin: 0; }
  .date, .quiet { color: var(--db-muted); }
  .num { font-variant-numeric: tabular-nums; font-weight: 600; }
</style>
