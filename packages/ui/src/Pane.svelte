<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { useT } from './context.js';

  /** `returnFocus` names where focus goes on close (default: the element focused when the pane opened). */
  let {
    title,
    onClose,
    returnFocus,
    children,
  }: { title: string; onClose: () => void; returnFocus?: (() => HTMLElement | null) | undefined; children?: Snippet | undefined } = $props();

  const t = useT();
  const uid = $props.id();
  const titleId = `pane-title-${uid}`;
  const FULLSCREEN_BELOW_PX = 700;

  let dialog = $state<HTMLDialogElement | null>(null);
  let full = $state(typeof window !== 'undefined' && window.innerWidth < FULLSCREEN_BELOW_PX);
  let closing = $state(false);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  function requestClose(): void {
    if (closing) return;
    closing = true;
    const ms = closeMs();
    if (ms > 0) closeTimer = setTimeout(onClose, ms);
    else onClose();
  }

  /** Length of the theme's closing animation (`--pane-ms`, set by the theme engine); 0 without one or with reduced motion. */
  function closeMs(): number {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
    return parseFloat(document.documentElement.style.getPropertyValue('--pane-ms')) || 0;
  }

  onMount(() => {
    const el = dialog;
    if (!el) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // A modal dialog traps focus and inerts the rest of the page.
    if (!el.open) el.showModal();
    const onResize = (): void => {
      full = window.innerWidth < FULLSCREEN_BELOW_PX;
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      clearTimeout(closeTimer);
      if (el.open) el.close();
      const target = returnFocus?.();
      if (target?.isConnected) target.focus();
      else if (previous?.isConnected && previous !== document.body) previous.focus();
      else if (returnFocus) document.querySelector<HTMLElement>('[data-focus-fallback]')?.focus();
    };
  });
</script>

<dialog
  bind:this={dialog}
  class="pane"
  class:full
  class:closing
  data-part="pane"
  aria-labelledby={titleId}
  oncancel={(e) => {
    e.preventDefault();
    requestClose();
  }}
  onclick={(e) => {
    if (e.target === dialog) requestClose();
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      requestClose();
    }
  }}
>
  <div class="inner">
    <header class="bar">
      <h2 id={titleId} class="title" data-part="pane-title">{title}</h2>
      <button type="button" class="close" aria-label={t('pane.close', 'Close')} onclick={requestClose}>
<span aria-hidden="true">✕</span>
      </button>
    </header>
    <div class="content">{@render children?.()}</div>
  </div>
</dialog>

<style>
  .pane {
    box-sizing: border-box; width: min(960px, calc(100vw - 2rem)); max-width: 960px; max-height: 90vh; padding: 0; margin: auto;
    color: var(--db-fg, #15181d); background: var(--db-surface, #fff); border: var(--db-border, 1px solid #c9ced6);
    border-radius: var(--db-radius, 8px); overflow: hidden;
    animation: var(--pane-in, db-pane-fade) var(--pane-ms, 150ms) ease-out;
  }
  .pane.full { width: 100vw; max-width: none; height: 100dvh; max-height: none; border-radius: 0; border: 0; }
  .pane.closing { animation: var(--pane-out, none) var(--pane-ms, 0ms) ease-in forwards; }
  .pane::backdrop { background: rgba(0, 0, 0, 0.5); }
  .inner { display: flex; flex-direction: column; max-height: inherit; height: 100%; }
  .bar { display: flex; align-items: center; gap: 0.5rem; padding: 0.75rem 1rem; border-bottom: var(--db-border, 1px solid #c9ced6); }
  .title { flex: 1; margin: 0; font-size: 1.1rem; font-family: var(--db-font-heading, inherit); text-transform: var(--db-heading-case, none); letter-spacing: var(--db-heading-track, normal); }
  .content { flex: 1; min-height: 0; padding: 1rem; overflow: auto; }
  .close { padding: 0.25rem 0.5rem; font: inherit; color: inherit; background: transparent; border: 0; border-radius: var(--db-radius, 8px); cursor: pointer; }
  @media (pointer: coarse) { .close { min-width: 44px; min-height: 44px; } }
  .close:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  @keyframes -global-db-pane-fade { from { opacity: 0; } to { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .pane, .pane.closing { animation: none; } }
</style>
