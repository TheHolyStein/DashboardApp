<script lang="ts">
  import type { TileProps } from '@dash/contract';
  let { t }: TileProps<{ nextEvent: { title: string } | null }> = $props();
</script>

<button data-edit>{t('m.clock.add', 'Add')}</button>
