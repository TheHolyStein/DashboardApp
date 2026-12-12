<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  type Props = Omit<HTMLButtonAttributes, 'children'> & {
    variant?: 'primary' | 'ghost' | 'danger';
    /** `icon` is square and for icon-only buttons: always pass an `aria-label`. */
    size?: 'md' | 'sm' | 'icon';
    /** Work in progress: disabled and `aria-busy`, same size and label (no layout shift). */
    busy?: boolean;
    children?: Snippet;
    /** The underlying element (bindable), e.g. to move focus. */
    ref?: HTMLButtonElement | null;
  };
  // `rest` carries data-edit, aria-* and any other native attribute.
  let { variant = 'ghost', size = 'md', type = 'button', disabled, busy = false, onclick, children, ref = $bindable(null), ...rest }: Props = $props();
</script>

<button bind:this={ref} class="btn {variant} {size}" class:busy {type} disabled={disabled || busy} aria-busy={busy ? 'true' : undefined} {onclick} {...rest}>{@render children?.()}</button>

<style>
  .btn {
    font: inherit; padding: 0.45rem 0.9rem; border-radius: var(--db-radius, 8px); cursor: pointer;
    border: var(--db-border, 1px solid #c9ced6); color: var(--db-fg, #15181d); background: transparent;
    transition: background-color 120ms ease;
  }
  /* No accent or danger fill: the label colour is only guaranteed on the surface, so the variant shows in the border. */
  .primary { background: var(--db-surface); border: 2px solid var(--db-accent); color: var(--db-fg); }
  .danger { background: var(--db-surface); border: 2px solid var(--db-crit); color: var(--db-fg); }
  .ghost:hover:not(:disabled) { background: var(--db-surface-2, #eef0f4); }
  .btn.sm { padding: 0.25rem 0.6rem; font-size: 0.875em; }
  .btn.icon { padding: 0.35rem; min-width: 2rem; min-height: 2rem; aspect-ratio: 1; display: inline-grid; place-items: center; line-height: 1; }
  .btn.busy { cursor: progress; }
  .btn:disabled { opacity: 0.55; cursor: not-allowed; }
  .btn:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  @media (pointer: coarse) { .btn { min-height: 44px; } .btn.icon { min-width: 44px; } }
  @media (prefers-reduced-motion: reduce) { .btn { transition: none; } }
</style>
