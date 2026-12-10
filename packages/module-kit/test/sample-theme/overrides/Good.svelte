<script lang="ts">
  import type { TileProps } from '@dash/contract';
  let { data, t, level, isOwner }: TileProps<{ nextEvent: { title: string } | null }> = $props();
</script>

<div>
  <p>{t('m.clock.timers', 'Timers')}</p>
  {#if data?.nextEvent}<p data-user>{data.nextEvent.title}</p>{/if}
  {#if level === 'edit' && isOwner}<button data-edit>{t('m.clock.add', 'Add')}</button>{/if}
</div>
