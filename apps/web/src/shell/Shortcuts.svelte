<script lang="ts">
  import { Button } from '@dash/ui';
  import { t } from '../lib/i18n.js';
  import { page } from '../lib/page.svelte.js';
  import { pages } from '../lib/pages.svelte.js';
  import { session } from '../lib/session.svelte.js';

  let open = $state(false);
  let dialog = $state<HTMLDialogElement | null>(null);
  let opener: HTMLElement | null = null;

  const canEdit = $derived(!page.current && !!pages.current && pages.current.ownerId === session.me?.id);

  function typing(el: EventTarget | null): boolean {
    return el instanceof Element && !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
  }

  function onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    if (open) return; // the dialog handles its own keys
    if (document.querySelector('dialog[open]')) return;
    switch (e.key) {
      case 'e':
        if (!canEdit) return;
        pages.setEditing(!pages.editing);
        break;
      case '[':
        pages.prev();
        break;
      case ']':
        pages.next();
        break;
      case '?':
        opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        open = true;
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  function close(): void {
    open = false;
    const o = opener;
    opener = null;
    queueMicrotask(() => (o?.isConnected ? o : document.querySelector<HTMLElement>('[data-focus-fallback]'))?.focus());
  }

  $effect(() => {
    const el = dialog;
    if (!el) return;
    if (!el.open) el.showModal();
    return () => {
      if (el.open) el.close();
    };
  });

  const rows = $derived([
    { keys: 'e', text: t('shortcuts.edit', 'Toggle edit mode') },
    { keys: '[', text: t('shortcuts.prev', 'Previous page') },
    { keys: ']', text: t('shortcuts.next', 'Next page') },
    { keys: '?', text: t('shortcuts.help', 'Show this list') },
  ]);
</script>

<svelte:window onkeydown={onKey} />

{#if open}
  <dialog
    bind:this={dialog}
    class="shortcuts"
    aria-labelledby="shortcuts-title"
    oncancel={(e) => {
      e.preventDefault();
      close();
    }}
    onkeydown={(e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    }}
  >
    <h2 id="shortcuts-title">{t('shortcuts.title', 'Keyboard shortcuts')}</h2>
    <dl>
      {#each rows as r (r.keys)}
        <dt><kbd>{r.keys}</kbd></dt>
        <dd>{r.text}</dd>
      {/each}
    </dl>
    <div class="row"><Button data-autofocus onclick={close}>{t('shortcuts.close', 'Close')}</Button></div>
  </dialog>
{/if}

<style>
  .shortcuts {
    max-width: min(24rem, calc(100vw - 2rem)); padding: 1rem; margin: auto; color: var(--db-fg, #15181d);
    background: var(--db-surface, #fff); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
  }
  .shortcuts::backdrop { background: rgba(0, 0, 0, 0.5); }
  h2 { margin: 0 0 0.5rem; font-size: 1.1rem; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 0.4rem 1rem; margin: 0 0 1rem; }
  dt, dd { margin: 0; }
  kbd { font: inherit; padding: 0.1rem 0.45rem; border: var(--db-border, 1px solid #c9ced6); border-radius: 4px; }
  .row { display: flex; justify-content: flex-end; }
</style>
