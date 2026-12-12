<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createWood } from './wood.js';
  import day from './wood-day.webp';
  import night from './wood-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="hundred-acre/wood" images={{ day, night }} create={createWood} {...props} />
