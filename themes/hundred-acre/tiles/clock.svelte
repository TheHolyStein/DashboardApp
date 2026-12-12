<script lang="ts">
  // The face sits on a sheet of its own, drawn round with a pen line, beside the date and what is coming.
  import { untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { ArtTile, ClockExtras, newer, useNow, wallClock, type ClockData, type ClockSettings } from '@dash/ui/theme-tiles';
  import Honeypot from '../clock/Honeypot.svelte';
  import Storybook from '../clock/Storybook.svelte';

  let tile: TileProps<ClockData, ClockSettings> = $props();

  // A snapshot older than the one on screen (a late or reordered push) is ignored.
  let data = $state.raw(untrack(() => tile.data));
  $effect.pre(() => {
    const next = tile.data;
    if (next) untrack(() => (data = newer(data, next)));
  });

  const FACES = { honeypot: Honeypot, storybook: Storybook };
  const Face = $derived(FACES[tile.settings.face as keyof typeof FACES] ?? Honeypot);
  const timeZone = $derived(tile.settings.timeZone || tile.timeZone);
  const ticker = useNow(() => tile.settings.showSeconds === true || (data?.timers.length ?? 0) > 0);
  const wall = $derived(wallClock(ticker.now, timeZone));
</script>

<ArtTile wideArt>
  {#snippet art()}
    <div class="sheet" data-hour={wall.h}>
      <div class="face" data-user><Face now={ticker.now} mode={tile.mode} size={tile.size} showSeconds={tile.settings.showSeconds === true} hour12={tile.settings.hour12 === true} {timeZone} {...tile.settings.label ? { label: tile.settings.label } : {}} /></div>
    </div>
  {/snippet}
  {#if tile.size.h >= 2}<ClockExtras tile={{ ...tile, data }} now={ticker.now} {timeZone} />{/if}
</ArtTile>

<style>
  .sheet { position: relative; }
  .face { position: absolute; inset: 2px 6px; }
</style>
