<script lang="ts">
  type Props = { name: string; color: string; selected?: boolean; onclick?: () => void };
  let { name, color, selected = false, onclick }: Props = $props();
</script>

{#if onclick}
  <button type="button" class="chip tap" class:selected aria-pressed={selected} style:--tag={color} {onclick}><span class="dot"></span>{name}</button>
{:else}
  <span class="chip" class:selected style:--tag={color}><span class="dot"></span>{name}</span>
{/if}

<style>
  .chip {
    display: inline-flex; align-items: center; gap: 0.35rem; font: inherit; font-size: 0.9em; padding: 0.15rem 0.6rem;
    border-radius: 999px; border: 1px solid var(--tag, currentColor); background: transparent; color: var(--db-fg, #15181d);
  }
  .tap { cursor: pointer; }
  .dot { width: 0.6rem; height: 0.6rem; border-radius: 50%; background: var(--tag, currentColor); flex: none; }
  .selected { background: var(--db-surface-2, #eef0f4); border-width: 2px; font-weight: 600; }
  .chip:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  @media (pointer: coarse), (max-width: 600px) { .tap { min-height: 44px; padding-inline: 0.9rem; } }
</style>
