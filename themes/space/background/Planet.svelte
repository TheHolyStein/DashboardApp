<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createPlanet } from './planet.js';
  import day from './planet-day.webp';
  import night from './planet-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="space/planet" images={{ day, night }} create={createPlanet} {...props} />
