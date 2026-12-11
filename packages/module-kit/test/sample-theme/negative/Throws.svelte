<script lang="ts">
  import type { BackgroundProps } from '@dash/contract';
  let { mode }: BackgroundProps = $props();
  // Deliberate: the throw on first render is the negative sample.
  // svelte-ignore state_referenced_locally
  if (mode === 'night') throw new Error('night unsupported');
</script>

<div></div>
