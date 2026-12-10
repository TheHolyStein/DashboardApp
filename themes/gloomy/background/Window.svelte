<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createWindow } from './window.js';
  import day from './window-day.webp';
  import night from './window-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="gloomy/window" images={{ day, night }} create={createWindow} {...props} />
