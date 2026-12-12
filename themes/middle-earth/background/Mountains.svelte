<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createMountains } from './mountains.js';
  import day from './mountains-day.webp';
  import night from './mountains-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="middle-earth/mountains" images={{ day, night }} create={createMountains} {...props} />
