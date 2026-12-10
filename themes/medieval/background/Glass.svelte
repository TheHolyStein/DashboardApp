<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createGlass } from './glass.js';
  import day from './glass-day.webp';
  import night from './glass-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="medieval/glass" images={{ day, night }} create={createGlass} {...props} />
