<script lang="ts">
  // The face fills the tile inside a HUD frame whose bright part is the share of the day that has passed.
  import { untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { ArtTile, ClockExtras, newer, useNow, wallClock, type ClockData, type ClockSettings } from '@dash/ui/theme-tiles';
  import Orbit from '../clock/Orbit.svelte';
  import Segment from '../clock/Segment.svelte';
  import Stardate from '../clock/Stardate.svelte';

  let tile: TileProps<ClockData, ClockSettings> = $props();

  // A snapshot older than the one on screen (a late or reordered push) is ignored.
  let data = $state.raw(untrack(() => tile.data));
  $effect.pre(() => {
    const next = tile.data;
    if (next) untrack(() => (data = newer(data, next)));
  });

  const FACES = { segment: Segment, orbit: Orbit, stardate: Stardate };
  const Face = $derived(FACES[tile.settings.face as keyof typeof FACES] ?? Segment);
  const timeZone = $derived(tile.settings.timeZone || tile.timeZone);
  const ticker = useNow(() => tile.settings.showSeconds === true || (data?.timers.length ?? 0) > 0);
  const wall = $derived(wallClock(ticker.now, timeZone));
  const dayShare = $derived(((wall.h * 60 + wall.m) / 1440) * 100);
</script>

<ArtTile wideArt>
  {#snippet art()}
  <div class="hud" data-day-share={dayShare.toFixed(1)}>
    <svg class="ring" aria-hidden="true">
      <rect class="track" x="2" y="2" rx="12" pathLength="100" />
      <rect class="done" x="2" y="2" rx="12" pathLength="100" stroke-dasharray={`${dayShare} 100`} />
    </svg>
    <div class="face" data-user><Face now={ticker.now} mode={tile.mode} size={tile.size} showSeconds={tile.settings.showSeconds === true} hour12={tile.settings.hour12 === true} {timeZone} {...tile.settings.label ? { label: tile.settings.label } : {}} /></div>
  </div>
  {/snippet}
  {#if tile.size.h >= 2}<ClockExtras tile={{ ...tile, data }} now={ticker.now} {timeZone} />{/if}
</ArtTile>

<style>
  .hud { position: relative; }
  .ring { position: absolute; inset: 0; width: 100%; height: 100%; }
  rect { width: calc(100% - 4px); height: calc(100% - 4px); fill: none; stroke-width: 1.5; }
  .track { stroke: var(--db-border-color); opacity: 0.6; }
  .done { stroke: var(--db-accent); stroke-width: 2.5; }
  .face { position: absolute; inset: 7px 14px; }
</style>
