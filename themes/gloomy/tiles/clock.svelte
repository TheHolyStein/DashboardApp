<script lang="ts">
  // The face over a faint weekday, like a watermark in the paper.
  import { untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { ArtTile, ClockExtras, formatDate, newer, useNow, type ClockData, type ClockSettings } from '@dash/ui/theme-tiles';
  import Almanac from '../clock/Almanac.svelte';
  import Mourning from '../clock/Mourning.svelte';
  import Pendulum from '../clock/Pendulum.svelte';

  let tile: TileProps<ClockData, ClockSettings> = $props();

  // A snapshot older than the one on screen (a late or reordered push) is ignored.
  let data = $state.raw(untrack(() => tile.data));
  $effect.pre(() => {
    const next = tile.data;
    if (next) untrack(() => (data = newer(data, next)));
  });

  const FACES = { mourning: Mourning, pendulum: Pendulum, almanac: Almanac };
  const Face = $derived(FACES[tile.settings.face as keyof typeof FACES] ?? Mourning);
  const timeZone = $derived(tile.settings.timeZone || tile.timeZone);
  const ticker = useNow(() => tile.settings.showSeconds === true || (data?.timers.length ?? 0) > 0);
  // The almanac writes the weekday itself.
  const watermark = $derived(Face === Almanac ? '' : formatDate(ticker.now, tile.locale, timeZone, { weekday: 'long' }));
</script>

<ArtTile wideArt>
  {#snippet art()}
    <div class="hour">
      <span class="watermark" aria-hidden="true" data-value>{watermark}</span>
      <div class="face" data-user><Face now={ticker.now} mode={tile.mode} size={tile.size} showSeconds={tile.settings.showSeconds === true} hour12={tile.settings.hour12 === true} {timeZone} {...tile.settings.label ? { label: tile.settings.label } : {}} /></div>
    </div>
  {/snippet}
  {#if tile.size.h >= 2}<ClockExtras tile={{ ...tile, data }} now={ticker.now} {timeZone} />{/if}
</ArtTile>

<style>
  .hour { position: relative; overflow: hidden; container-type: size; }
  .watermark { position: absolute; inset: 0; display: grid; place-items: center; font-family: var(--db-font-display); font-size: min(19cqw, 90cqh); letter-spacing: 0.04em; white-space: nowrap; color: var(--db-fg); opacity: 0.08; }
  .face { position: absolute; inset: 0; }
</style>
