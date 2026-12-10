<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  import { Scene } from '@dash/ui/scene';
  import { createCity } from './city.js';
  import day from './city-day.webp';
  import night from './city-night.webp';

  let props: BackgroundProps = $props();
</script>

<Scene id="gloomy/city" images={{ day, night }} create={createCity} {...props} />
