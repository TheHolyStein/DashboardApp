<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createDesk } from './desk.js';
  import day from './desk-day.webp';
  import night from './desk-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="medieval/desk" images={{ day, night }} create={createDesk} {...props} />
