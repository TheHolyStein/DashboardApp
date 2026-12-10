<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createStarfield } from './starfield.js';
  import day from './starfield-day.webp';
  import night from './starfield-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="space/starfield" images={{ day, night }} create={createStarfield} {...props} />
