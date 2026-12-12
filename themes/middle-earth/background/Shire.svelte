<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createShire } from './shire.js';
  import day from './shire-day.webp';
  import night from './shire-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="middle-earth/shire" images={{ day, night }} create={createShire} {...props} />
