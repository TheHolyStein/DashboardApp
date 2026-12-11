<script lang="ts">
  import { initials, userColor } from './user-color.js';

  type Props = { id: string | null; name: string; size?: 'sm' | 'md' };
  let { id, name, size = 'md' }: Props = $props();
</script>

<span class="chip {size}" title={name} data-shared={id === null ? 'true' : undefined} style:--uc={id === null ? undefined : userColor(id)}>
  <span aria-hidden="true">{initials(name)}</span><span class="sr">{name}</span>
</span>

<style>
  .chip {
    display: inline-flex; align-items: center; justify-content: center; flex: none; border-radius: 50%; font-weight: 600; line-height: 1;
    background: var(--uc, var(--db-surface-2, #eef0f4)); color: var(--uc, var(--db-fg, #15181d));
  }
  /* Palette colours are guaranteed 4.5:1 with white; the neutral (shared) chip keeps the theme foreground. */
  .chip[style*='--uc'] { color: #fff; }
  .sm { width: 1.5rem; height: 1.5rem; font-size: 0.65rem; }
  .md { width: 2rem; height: 2rem; font-size: 0.8rem; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .chip { position: relative; }
</style>
