<script lang="ts">
  import type { TileProps } from '@dash/contract';
  let { data }: TileProps<{ nextEvent: { title: string } | null }> = $props();
</script>

<p>Hardcoded words {data?.nextEvent?.title}</p>
