<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { Snapshot } from '../manifest.js';
  import Care from './Care.svelte';

  let { data, level, isOwner, api, t, size }: TileProps<Snapshot> = $props();
</script>

<section class="pet">
  {#if data}
    <Care {data} canEdit={level === 'edit' && isOwner} {api} {t} compact={size.w < 3} />
  {:else}
    <p>{t('m.pet.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .pet {
    height: 100%;
    display: grid;
    align-content: safe center;
    color: var(--db-fg);
  }
  p {
    margin: 0;
  }
</style>
