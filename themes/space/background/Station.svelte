<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createStation } from './station.js';
  import day from './station-day.webp';
  import night from './station-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="space/station" images={{ day, night }} create={createStation} {...props} />
