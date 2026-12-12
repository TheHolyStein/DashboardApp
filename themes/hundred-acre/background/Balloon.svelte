<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createBalloon } from './balloon.js';
  import day from './balloon-day.webp';
  import night from './balloon-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="hundred-acre/balloon" images={{ day, night }} create={createBalloon} {...props} />
