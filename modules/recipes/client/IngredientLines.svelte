<script lang="ts">
  // Live read-back of the ingredient lines typed in the editor: what the parser makes of each (qty · unit · name).
  import type { Translate } from '@dash/contract';
  import { splitText } from './store.svelte.js';

  let { lines, t, locale }: { lines: string[]; t: Translate; locale: string } = $props();
</script>

{#if lines.length > 0}
  <ol class="parsed" aria-label={t('module.recipes.parsed', 'How the lines are read')}>
    {#each lines as line, i (i)}
      <li data-user>{splitText(line, locale)}</li>
    {/each}
  </ol>
{/if}

<style>
  .parsed { margin: 0.4rem 0 0; padding-inline-start: 1.4rem; color: var(--db-muted, #4a5260); font-size: 0.9em; }
</style>
