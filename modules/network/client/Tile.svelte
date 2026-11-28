<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { Snapshot } from '../manifest.js';

  let { data, t }: TileProps<Snapshot> = $props();
</script>

<section>
  <h3>{t('m.network.title', 'Network')}</h3>
  {#if data}
    <p>{data.online ? t('m.network.online', 'Online') : t('m.network.offline', 'Offline')}</p>
  {:else}
    <p>{t('m.network.loading', 'Loading')}</p>
  {/if}
</section>
