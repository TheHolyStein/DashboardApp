<script lang="ts">
  // A woodcut moon among rays; the dark part is hatched.
  import type { TileProps } from '@dash/contract';
  import { moonPath } from '@dash/ui/scene-kit';
  import { ArtTile, MoonLines, formatPercent, phaseLabel, type MoonData } from '@dash/ui/theme-tiles';

  let tile: TileProps<MoonData> = $props();

  const rays = Array.from({ length: 24 }, (_, i) => i * 15);
  const hatch = Array.from({ length: 15 }, (_, i) => -0.98 + i * 0.14);
</script>

{#snippet disc()}
  {#if tile.data}
    <svg viewBox="-1.5 -1.5 3 3" role="img" aria-label={`${phaseLabel(tile.t, tile.data.name)}, ${formatPercent(tile.data.illumination, tile.locale)}`}>
      {#each rays as deg (deg)}<path class="ray" d={deg % 30 === 0 ? 'M-.07 -1.1L0 -1.46L.07 -1.1z' : 'M-.03 -1.1L0 -1.3L.03 -1.1z'} transform={`rotate(${deg})`} />{/each}
      <circle class="dark" r="1" />
      {#each hatch as y (y)}<line class="hatch" x1={-Math.sqrt(1 - y * y)} x2={Math.sqrt(1 - y * y)} y1={y} y2={y} />{/each}
      <path class="lit" d={moonPath(tile.data.phase, tile.data.southern)} />
      <path class="face" d="M-.42 -.28q.14 -.12 .28 0M.14 -.28q.14 -.12 .28 0M0 -.2q-.14 .3 0 .36M-.28 .42q.28 .2 .56 0" />
      <circle class="edge" r="1" />
    </svg>
  {/if}
{/snippet}

<ArtTile art={tile.data ? disc : undefined}>
  <MoonLines {tile} />
</ArtTile>

<style>
  .ray { fill: var(--db-accent); }
  .dark { fill: #3b2412; }
  .hatch { stroke: #8a6a34; stroke-width: 0.035; }
  .lit { fill: #f3e2ae; }
  .face { fill: none; stroke: #7a5a38; stroke-width: 0.06; stroke-linecap: round; }
  .edge { fill: none; stroke: var(--db-fg); stroke-width: 0.06; }
</style>
