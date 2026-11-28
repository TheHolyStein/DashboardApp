<script lang="ts">
  import type { DetailProps } from '@dash/contract';
  import { Button } from '@dash/ui';
  import type { Snapshot } from '../manifest.js';

  let { data, t, close }: DetailProps<Snapshot> = $props();
</script>

<section>
  <h2>{t('m.network.detail', 'Network')}</h2>
  {#if data}<p>{data.online ? t('m.network.online', 'Online') : t('m.network.offline', 'Offline')}</p>{/if}
  <Button onclick={() => close()}>{t('m.network.close', 'Close')}</Button>
</section>
