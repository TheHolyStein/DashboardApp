<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createMoor } from './moor.js';
  import day from './moor-day.webp';
  import night from './moor-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="gloomy/moor" images={{ day, night }} create={createMoor} {...props} />
