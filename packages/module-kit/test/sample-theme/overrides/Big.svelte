<script lang="ts">
  import type { TileProps } from '@dash/contract';
  let { size, t }: TileProps<{ nextEvent: { title: string } | null }> = $props();
  const label = $derived.by(() => {
    if (size.w < 3 || size.h < 2) throw new Error('too small');
    return t('m.clock.timers', 'Timers');
  });
</script>

<p>{label}</p>
