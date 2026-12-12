<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createMap } from './map.js';
  import day from './map-day.webp';
  import night from './map-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="middle-earth/map" images={{ day, night }} create={createMap} {...props} />
