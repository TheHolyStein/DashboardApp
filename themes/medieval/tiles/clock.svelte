<script lang="ts">
  // The face in an ornate frame.
  import { untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { ArtTile, ClockExtras, newer, useNow, type ClockData, type ClockSettings } from '@dash/ui/theme-tiles';
  import Roman from '../clock/Roman.svelte';
  import Sundial from '../clock/Sundial.svelte';
  import Tower from '../clock/Tower.svelte';

  let tile: TileProps<ClockData, ClockSettings> = $props();

  // A snapshot older than the one on screen (a late or reordered push) is ignored.
  let data = $state.raw(untrack(() => tile.data));
  $effect.pre(() => {
    const next = tile.data;
    if (next) untrack(() => (data = newer(data, next)));
  });

  const FACES = { roman: Roman, sundial: Sundial, tower: Tower };
  const Face = $derived(FACES[tile.settings.face as keyof typeof FACES] ?? Roman);
  const timeZone = $derived(tile.settings.timeZone || tile.timeZone);
  const ticker = useNow(() => tile.settings.showSeconds === true || (data?.timers.length ?? 0) > 0);
</script>

<ArtTile wideArt>
  {#snippet art()}
    <div class="frame">
      {#each ['nw', 'ne', 'sw', 'se'] as corner (corner)}
        <svg class={corner} viewBox="0 0 20 20" aria-hidden="true"><path d="M1 19V9C1 4 4 1 9 1H19M5 19V11C5 7 7 5 11 5H19M5 5c4 0 6 2 6 6-4 0-6-2-6-6z" /></svg>
      {/each}
      <div class="face" data-user><Face now={ticker.now} mode={tile.mode} size={tile.size} showSeconds={tile.settings.showSeconds === true} hour12={tile.settings.hour12 === true} {timeZone} {...tile.settings.label ? { label: tile.settings.label } : {}} /></div>
    </div>
  {/snippet}
  {#if tile.size.h >= 2}<ClockExtras tile={{ ...tile, data }} now={ticker.now} {timeZone} />{/if}
</ArtTile>

<style>
  .frame { position: relative; background: linear-gradient(var(--db-border-color) 0 0) center top / calc(100% - 36px) 1px no-repeat, linear-gradient(var(--db-border-color) 0 0) center bottom / calc(100% - 36px) 1px no-repeat; }
  svg { position: absolute; width: 18px; height: 18px; fill: none; stroke: var(--db-accent); stroke-width: 1.2; }
  .nw { top: 0; left: 0; }
  .ne { top: 0; right: 0; transform: scaleX(-1); }
  .sw { bottom: 0; left: 0; transform: scaleY(-1); }
  .se { right: 0; bottom: 0; transform: scale(-1); }
  .face { position: absolute; inset: 4px 12px; }
</style>
