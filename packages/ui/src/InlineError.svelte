<script lang="ts">
  import Button from './Button.svelte';
  import { useT } from './context.js';

  let { message, onretry }: { message: string; onretry?: (() => void | Promise<void>) | undefined } = $props();
  const t = useT();
  let busy = $state(false);
  async function retry(): Promise<void> {
    busy = true;
    try {
      await onretry?.();
    } finally {
      busy = false;
    }
  }
</script>

<div class="inline-error" role="alert">
  <span class="msg">{message}</span>
  {#if onretry}<Button size="sm" {busy} onclick={retry}>{t('ui.retry', 'Retry')}</Button>{/if}
</div>

<style>
  .inline-error {
    display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; padding: 0.4rem 0.6rem;
    color: var(--db-fg, #15181d); background: var(--db-surface, #fff);
    border: 1px solid var(--db-crit, #b42318); box-shadow: inset 3px 0 0 var(--db-crit, #b42318); border-radius: var(--db-radius, 8px);
  }
  .msg { flex: 1; min-width: 0; }
</style>
