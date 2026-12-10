<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createNebula } from './nebula.js';
  import day from './nebula-day.webp';
  import night from './nebula-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="space/nebula" images={{ day, night }} create={createNebula} {...props} />
