<script lang="ts">
  import type { TileProps } from '@dash/contract';
  let { data }: TileProps<{ nextEvent: { title: string } | null }> = $props();
</script>

<p data-user>{data!.nextEvent!.title}</p>
