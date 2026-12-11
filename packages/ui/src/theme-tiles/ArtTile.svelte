<script lang="ts">
  // Layout of an illustrated tile: the drawing beside the text on flat tiles, above it on tall ones. The drawing is never
  // cut off; text that does not fit scrolls, starting at its first line.
  import type { Snippet } from 'svelte';
  import { useT } from '../context.js';
  import { scrollFocus } from '../scroll-focus.js';

  let { art, children, faded = false, wideArt = false }: {
    art?: Snippet | undefined;
    children: Snippet;
    /** Old data: the drawing is dimmed. */
    faded?: boolean;
    /** The drawing takes all the room the text leaves instead of a square. */
    wideArt?: boolean;
  } = $props();
  const t = useT();
</script>

<div class="box">
  <div class="layout" class:wideArt class:bare={!art}>
    {#if art}<div class="art" class:faded data-part="art">{@render art()}</div>{/if}
    <div class="text" use:scrollFocus={t('tile.scrollable.text', 'Scrollable details')}>{@render children()}</div>
  </div>
</div>

<style>
  .box { container-type: size; width: 100%; height: 100%; min-height: 3rem; }
  .layout { display: flex; flex-direction: column; align-items: center; gap: 0.4rem; height: 100%; }
  .art { flex: 1 1 60%; width: 100%; min-height: 3rem; }
  .art > :global(*) { display: block; width: 100%; height: 100%; }
  .faded { opacity: 0.7; }
  .text { flex: 0 1 auto; min-width: 0; min-height: 0; max-width: 100%; max-height: 50%; overflow: auto; text-align: center; scrollbar-width: none; }
  .bare { justify-content: safe center; }
  .bare .text { max-height: 100%; }
  @container (max-height: 8.5rem) or (min-aspect-ratio: 8/5) {
    .layout { flex-direction: row; justify-content: center; gap: 0.75rem; }
    .art { flex: 0 1 auto; width: auto; height: 100%; max-width: 50%; aspect-ratio: 1; }
    .wideArt .art { flex: 1 1 60%; max-width: none; aspect-ratio: auto; }
    .text { max-height: 100%; text-align: start; }
    .wideArt .text { max-width: 40%; }
  }
</style>
