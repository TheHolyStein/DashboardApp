<script lang="ts">
  import Icon from './Icon.svelte';
  import UserChip from './UserChip.svelte';

  type Props = {
    title: string;
    kind: string;
    icon?: string;
    color?: string;
    done?: boolean | null;
    user?: { id: string | null; name: string };
    compact?: boolean;
    ontoggle?: () => void;
    onopen?: () => void;
  };
  let { title, kind, icon, color, done, user, compact = false, ontoggle, onopen }: Props = $props();
</script>

<div class="item" class:compact data-kind={kind} data-done={done === true ? '' : undefined} style:--ci={color}>
  {#if done !== null && done !== undefined}
    <span class="box"><input type="checkbox" checked={done} aria-label={title} onchange={() => ontoggle?.()} /></span>
  {:else if icon}
    <Icon name={icon} size={16} />
  {/if}
  {#if onopen}
    <button type="button" class="title open" class:strike={done === true} onclick={() => onopen()}>{title}</button>
  {:else}
    <span class="title" class:strike={done === true}>{title}</span>
  {/if}
  {#if user && !compact}<UserChip id={user.id} name={user.name} size="sm" />{/if}
</div>

<style>
  .item {
    display: flex; align-items: center; gap: 0.4rem; min-width: 0; padding: 0.15rem 0.4rem; border-inline-start: 3px solid var(--ci, var(--db-accent));
    color: var(--db-fg, #15181d); border-radius: var(--db-radius, 4px);
  }
  .compact { font-size: 0.85em; padding-block: 0; }
  .box { display: inline-flex; align-items: center; justify-content: center; min-width: 1.5rem; min-height: 1.5rem; }
  .box input { margin: 0; accent-color: var(--db-accent); cursor: pointer; }
  .title { flex: 1; min-width: 0; overflow-wrap: anywhere; text-align: start; }
  .open { font: inherit; color: inherit; background: transparent; border: 0; padding: 0; cursor: pointer; }
  .strike { text-decoration: line-through; color: var(--db-muted, #4a5260); }
  .open:focus-visible, .box input:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  @media (pointer: coarse), (max-width: 600px) {
    .item { min-height: 44px; }
    .box { min-width: 44px; min-height: 44px; }
    .open { align-self: stretch; }
  }
</style>
