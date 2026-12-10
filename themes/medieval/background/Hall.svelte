<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createHall } from './hall.js';
  import day from './hall-day.webp';
  import night from './hall-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="medieval/hall" images={{ day, night }} create={createHall} {...props} />
