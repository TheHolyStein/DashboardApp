<script lang="ts">
  // The little moon of the planet scene, close up.
  import type { TileProps } from '@dash/contract';
  import { moonPath, rng } from '@dash/ui/scene-kit';
  import { ArtTile, MoonLines, formatPercent, phaseLabel, type MoonData } from '@dash/ui/theme-tiles';

  let tile: TileProps<MoonData> = $props();

  const rand = rng('space/moon');
  const craters = Array.from({ length: 9 }, () => {
    const [a, d] = [rand() * 6.28, Math.sqrt(rand()) * 0.78];
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.06 + rand() * 0.13 };
  });
</script>

{#snippet disc()}
  {#if tile.data}
    <svg viewBox="-1.3 -1.3 2.6 2.6" role="img" aria-label={`${phaseLabel(tile.t, tile.data.name)}, ${formatPercent(tile.data.illumination, tile.locale)}`}>
      <circle class="orbit" r="1.22" />
      <circle class="dark" r="1" />
      <path class="lit" d={moonPath(tile.data.phase, tile.data.southern)} />
      {#each craters as c, i (i)}<circle class="crater" cx={c.x} cy={c.y} r={c.r} />{/each}
    </svg>
  {/if}
{/snippet}

<ArtTile art={tile.data ? disc : undefined}>
  <MoonLines {tile} />
</ArtTile>

<style>
  .orbit { fill: none; stroke: var(--db-border-color); stroke-width: 0.02; stroke-dasharray: 0.08 0.06; }
  .dark { fill: #1b2444; }
  .lit { fill: #dfe8f7; }
  .crater { fill: #0a1030; opacity: 0.18; }
</style>
