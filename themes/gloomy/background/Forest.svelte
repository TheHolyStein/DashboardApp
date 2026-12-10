<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createForest } from './forest.js';
  import day from './forest-day.webp';
  import night from './forest-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="gloomy/forest" images={{ day, night }} create={createForest} {...props} />
