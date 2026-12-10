<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '../../lib/i18n.js';

  let { id, name, onClose, returnFocus }: { id: string; name: string; onClose: () => void; returnFocus: () => HTMLElement | null } = $props();

  const uid = $props.id();
  const src = $derived(`/apps/${id}/`);
  let dialog = $state<HTMLDialogElement | null>(null);

  // Same focus handling as Pane: a modal dialog traps focus; focus returns to the opener when it closes.
  onMount(() => {
    const el = dialog;
    if (!el) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!el.open) el.showModal();
    return () => {
      if (el.open) el.close();
      const target = returnFocus();
      if (target?.isConnected) target.focus();
      else if (previous?.isConnected && previous !== document.body) previous.focus();
      else document.querySelector<HTMLElement>('[data-focus-fallback]')?.focus();
    };
  });
</script>

<dialog
  bind:this={dialog}
  class="layer"
  data-part="app-layer"
  aria-labelledby={`${uid}-title`}
  oncancel={(e) => {
    e.preventDefault();
    onClose();
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }}
>
  <header class="bar">
    <button type="button" class="home" onclick={onClose}><span aria-hidden="true">⌂ </span>{t('launcher.dashboard', 'Dashboard')}</button>
    <h2 id={`${uid}-title`} class="title">{name}</h2>
    <a class="plain" href={src}>{t('launcher.openPlain', 'Open without frame')}</a>
  </header>
  <iframe {src} title={name} class="frame"></iframe>
</dialog>

<style>
  .layer {
    box-sizing: border-box; width: 100vw; max-width: none; height: 100dvh; max-height: none; margin: 0; padding: 0; border: 0;
    color: var(--db-fg, #15181d); background: var(--db-surface, #fff);
  }
  .layer[open] { display: flex; flex-direction: column; }
  .bar { display: flex; align-items: center; gap: 0.75rem; padding: 0.4rem 0.75rem; border-bottom: var(--db-border, 1px solid #c9ced6); }
  .title { flex: 1; min-width: 0; margin: 0; overflow: hidden; font-size: 1rem; text-overflow: ellipsis; white-space: nowrap; }
  .home {
    font: inherit; color: var(--db-fg, #15181d); background: transparent; cursor: pointer; padding: 0.35rem 0.7rem;
    border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
  }
  .home:focus-visible, .plain:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .plain { color: var(--db-fg, #15181d); font-size: 0.9em; }
  .frame { flex: 1; min-height: 0; width: 100%; border: 0; background: #fff; }
</style>
