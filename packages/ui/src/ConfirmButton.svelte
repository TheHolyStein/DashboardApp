<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import Button from './Button.svelte';
  import { useT } from './context.js';

  const TIMEOUT_MS = 4000;
  let {
    label,
    confirmLabel,
    onconfirm,
    variant = 'danger',
    size = 'md',
    disabled = false,
    ariaLabel,
  }: {
    label: string;
    confirmLabel?: string | undefined;
    onconfirm: () => void | Promise<void>;
    variant?: 'primary' | 'ghost' | 'danger';
    size?: 'md' | 'sm' | 'icon';
    disabled?: boolean;
    ariaLabel?: string | undefined;
  } = $props();

  const t = useT();
  let armed = $state(false);
  let busy = $state(false);
  let confirmEl = $state<HTMLButtonElement | null>(null);
  let startEl = $state<HTMLButtonElement | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clear(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  function disarm(refocus = false): void {
    clear();
    armed = false;
    if (refocus) void tick().then(() => startEl?.focus());
  }
  async function arm(): Promise<void> {
    armed = true;
    clear();
    timer = setTimeout(() => disarm(), TIMEOUT_MS);
    await tick();
    confirmEl?.focus();
  }
  async function confirm(): Promise<void> {
    clear();
    busy = true;
    try {
      await onconfirm();
    } finally {
      busy = false;
      armed = false;
    }
  }
  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && armed && !busy) {
      e.stopPropagation();
      disarm(true);
    }
  }
  onDestroy(clear);
</script>

{#if armed}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <span class="confirm" role="group" aria-label={ariaLabel ?? label} {onkeydown}>
    <Button {variant} {size} {busy} onclick={confirm} bind:ref={confirmEl}>{confirmLabel ?? t('ui.confirm.sure', 'Sure?')}</Button>
    <Button {size} disabled={busy} onclick={() => disarm(true)}>{t('ui.cancel', 'Cancel')}</Button>
  </span>
{:else}
  <Button {variant} {size} {disabled} aria-label={ariaLabel} onclick={arm} bind:ref={startEl}>{label}</Button>
{/if}

<style>
  .confirm { display: inline-flex; gap: 0.35rem; align-items: center; }
</style>
