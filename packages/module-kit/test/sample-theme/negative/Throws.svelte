<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  let { mode }: BackgroundProps = $props();
  // svelte-ignore state_referenced_locally -- deliberate: the throw on first render is the negative sample
  if (mode === 'night') throw new Error('night unsupported');
</script>

<div></div>
