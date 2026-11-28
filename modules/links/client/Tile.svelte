<script lang="ts">
  // Quick links tile. At 1×1 only the icons show (each link keeps its label as its accessible name).
  // Nothing in the tile is interactive on its own: the links are the tile's content and the frame opens the detail pane.
  import type { TileProps } from '@dash/contract';
  import type { Settings } from '../manifest.js';
  import LinkGrid from './LinkGrid.svelte';

  let { settings, size, level, isOwner, t }: TileProps<unknown, Settings> = $props();

  const links = $derived(settings?.links ?? []);
  const layout = $derived(settings?.layout ?? 'grid');
  const iconsOnly = $derived(size.w === 1 && size.h === 1);
</script>

<div class="tile">
  {#if links.length === 0}
    <p class="empty">
      {level === 'edit' && isOwner
        ? t('m.links.setup', 'No links yet. Open settings to add some.')
        : t('m.links.none', 'No links yet.')}
    </p>
  {:else}
    <LinkGrid {links} {layout} {iconsOnly} />
  {/if}
</div>

<style>
  .tile {
    height: 100%;
    color: var(--db-fg, inherit);
    overflow: auto;
  }
  .empty {
    margin: 0;
  }
</style>
