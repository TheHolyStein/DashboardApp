<script lang="ts">
  import type { Snippet } from 'svelte';

  type Props = {
    checked: boolean;
    label: string;
    meta?: string;
    disabled?: boolean;
    progress?: { done: number; total: number };
    ontoggle: () => void;
    onopen?: () => void;
    children?: Snippet;
  };
  let { checked, label, meta, disabled = false, progress, ontoggle, onopen, children }: Props = $props();
</script>

<div class="row" class:done={checked}>
  <span class="box"><input type="checkbox" {checked} {disabled} aria-label={label} onchange={() => ontoggle()} /></span>
  {#if onopen}
    <button type="button" class="text open" onclick={() => onopen()}>
      <span class="label">{label}</span>
      {#if meta}<span class="meta">{meta}</span>{/if}
    </button>
  {:else}
    <span class="text">
      <span class="label">{label}</span>
      {#if meta}<span class="meta">{meta}</span>{/if}
    </span>
  {/if}
  {#if progress}<span class="progress" aria-label="{progress.done} of {progress.total}">{progress.done}/{progress.total}</span>{/if}
  {@render children?.()}
</div>

<style>
  .row { display: flex; align-items: center; gap: 0.4rem; min-height: 44px; border-bottom: 1px solid var(--db-border-color, transparent); }
  .box { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; flex: none; }
  .box input { width: 1.25rem; height: 1.25rem; margin: 0; accent-color: var(--db-accent); cursor: pointer; }
  .box input:disabled { cursor: not-allowed; }
  .box input:focus-visible, .open:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .text { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; text-align: start; padding: 0.3rem 0; color: var(--db-fg, #15181d); }
  .open { font: inherit; background: transparent; border: 0; cursor: pointer; align-self: stretch; justify-content: center; }
  .label { overflow-wrap: anywhere; }
  .done .label { text-decoration: line-through; color: var(--db-muted, #4a5260); }
  .meta { font-size: 0.85em; color: var(--db-muted, #4a5260); }
  .progress { flex: none; font-size: 0.85em; color: var(--db-muted, #4a5260); font-variant-numeric: tabular-nums; padding-inline: 0.4rem; }
</style>
