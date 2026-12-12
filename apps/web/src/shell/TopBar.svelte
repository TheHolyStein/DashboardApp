<script lang="ts">
  import { Icon } from '@dash/ui';
  import { tick, type Snippet } from 'svelte';
  import { clientModules } from '../generated/modules.js';
  import type { HostRegistry } from '../lib/host.js';
  import { t } from '../lib/i18n.js';
  import { viewport } from '../lib/narrow.svelte.js';
  import { page as defaultPage, pageModules, type PageStore } from '../lib/page.svelte.js';
  import { pages } from '../lib/pages.svelte.js';
  import { nextMode, savePrefs, type ModePolicy } from '../lib/prefs.js';
  import { session } from '../lib/session.svelte.js';
  import { settingsArea } from '../lib/ui-state.svelte.js';
  import { theme, type ThemeEngine } from '../theme/engine.svelte.js';
  import EditBar from './EditBar.svelte';
  import Launcher from './Launcher.svelte';
  import Notifications from './Notifications.svelte';
  import PageButtons from './PageButtons.svelte';

  let {
    children,
    engine = theme,
    modules = clientModules,
    store = defaultPage,
  }: { children?: Snippet; engine?: Pick<ThemeEngine, 'setPolicy'>; modules?: HostRegistry; store?: PageStore } = $props();

  // Full-page modules get top-bar buttons on wide screens and the bottom tab bar on phones; there the dashboard
  // page tabs move into the account menu.
  const hasPageModules = $derived(pageModules(modules).length > 0);
  const tabsInMenu = $derived(viewport.narrow && hasPageModules);
  function showDashboardPage(id: string): void {
    closeMenu();
    store.drop();
    pages.select(id);
  }

  const title = $derived(t('app.title', 'Dashboard'));
  $effect(() => {
    document.title = title;
  });

  const policy = $derived(session.me?.prefs.modePolicy ?? 'system');
  const LABEL: Record<ModePolicy, () => string> = {
    day: () => t('mode.day', 'Day'),
    night: () => t('mode.night', 'Night'),
    system: () => t('mode.system', 'System'),
    sun: () => t('mode.sun', 'Sun'),
  };
  // Theme icon per policy; 'system' has no icon key and keeps a plain text glyph.
  const MODE_ICON: Record<ModePolicy, string | null> = { day: 'day', night: 'night', system: null, sun: 'clock' };
  let modeError = $state(false);
  let signOutError = $state(false);

  async function cycle(): Promise<void> {
    const before = policy;
    const next = nextMode(before);
    modeError = false;
    engine.setPolicy(next); // instant; the saved preference confirms it
    try {
      await savePrefs({ modePolicy: next });
    } catch {
      engine.setPolicy(before);
      modeError = true;
    }
  }

  let menuOpen = $state(false);
  let menuButton = $state<HTMLButtonElement | null>(null);
  let menuRoot = $state<HTMLElement | null>(null);

  function closeMenu(returnFocus = false): void {
    menuOpen = false;
    if (returnFocus) void tick().then(() => menuButton?.focus());
  }
  function onMenuKey(e: KeyboardEvent): void {
    // Forward Tab from the last item leaves the menu to the browser (relatedTarget is null then, so focusout cannot tell).
    if (menuOpen && e.key === 'Tab' && !e.shiftKey && menuRoot) {
      const items = menuRoot.querySelectorAll('#user-menu button');
      if (e.target === items[items.length - 1]) closeMenu();
    }
    if (menuOpen && e.key === 'Escape') {
      e.stopPropagation();
      closeMenu(true);
    }
  }
  function onMenuFocusOut(e: FocusEvent): void {
    // Tabbing out of the menu closes it (relatedTarget is null when the window loses focus: leave it open).
    if (menuOpen && menuRoot && e.relatedTarget instanceof Node && !menuRoot.contains(e.relatedTarget)) closeMenu();
  }
  function onDocClick(e: MouseEvent): void {
    if (menuOpen && menuRoot && e.target instanceof Node && !menuRoot.contains(e.target)) closeMenu();
  }
  function openSettings(): void {
    closeMenu();
    settingsArea.show('account');
  }
  function signOut(): void {
    closeMenu();
    signOutError = false;
    // A failed request leaves the session signed in (the server one may still be valid): tell the user, no unhandled rejection.
    session.logout().catch(() => {
      signOutError = true;
    });
  }
</script>

<svelte:document onclick={onDocClick} />

<header class="top" data-part="topbar">
  <h1 class="title">{title}</h1>
  {#if !tabsInMenu}<div class="tabs">{@render children?.()}</div>{/if}
  <div class="actions">
    {#if !viewport.narrow}<PageButtons {modules} {store} />{/if}
    <EditBar />
    <button
      type="button"
      class="icon"
      aria-label={t('topbar.mode', 'Colour mode: {mode}. Switch to {next}', { mode: LABEL[policy](), next: LABEL[nextMode(policy)]() })}
      onclick={() => void cycle()}
    >
      {#if MODE_ICON[policy]}<Icon name={MODE_ICON[policy]} />{:else}<span aria-hidden="true">◐</span>{/if}
    </button>
    {#if signOutError}<span role="alert" class="err">{t('topbar.signOutFailed', 'Could not sign out. Try again.')}</span>{/if}
    {#if modeError}<span role="alert" class="err">{t('topbar.modeFailed', 'Could not save the colour mode.')}</span>{/if}
    <Launcher />
    <Notifications />
    <div class="user" bind:this={menuRoot} onkeydown={onMenuKey} onfocusout={onMenuFocusOut} role="presentation">
      <button
        bind:this={menuButton}
        type="button"
        class="icon"
        aria-expanded={menuOpen}
        aria-controls="user-menu"
        aria-haspopup="true"
        aria-label={t('topbar.user', 'Account menu for {name}', { name: session.me?.name ?? '' })}
        onclick={() => (menuOpen = !menuOpen)}
      >
        <Icon name="user" /><span class="name">{session.me?.name}</span>
      </button>
      {#if menuOpen}
        <ul id="user-menu" class="menu">
          <li class="who">{session.me?.name}</li>
          {#if tabsInMenu}
            {#each pages.list as p (p.id)}
              <li>
                <button type="button" aria-current={!store.current && p.id === pages.currentId ? 'page' : undefined} onclick={() => showDashboardPage(p.id)}>{p.name}</button>
              </li>
            {/each}
          {/if}
          <li><button type="button" onclick={openSettings}>{t('topbar.settings', 'Settings')}</button></li>
          <li><button type="button" onclick={signOut}>{t('shell.signOut', 'Sign out')}</button></li>
        </ul>
      {/if}
    </div>
  </div>
</header>

<style>
  .top { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; padding: 0.5rem var(--db-gap, 8px); }
  .title { margin: 0; font-size: 1.15rem; font-family: var(--db-font-heading, inherit); text-transform: var(--db-heading-case, none); letter-spacing: var(--db-heading-track, normal); }
  .tabs { flex: 1 1 auto; min-width: 0; }
  .actions { display: flex; align-items: center; gap: 0.5rem; margin-left: auto; }
  .icon, .menu button {
    font: inherit; color: var(--db-fg, #15181d); background: transparent; cursor: pointer; padding: 0.4rem 0.6rem;
    border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
  }
  @media (pointer: coarse) { .icon, .menu button { min-height: 44px; } .icon { min-width: 44px; } }
  .name { margin-left: 0.4rem; }
  .err { color: var(--db-fg); font-size: 0.85em; border-left: 3px solid var(--db-crit); padding-left: 0.5em; }
  .user { position: relative; }
  .menu {
    position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; min-width: 11rem; margin: 0; padding: 0.25rem; list-style: none;
    background: var(--db-surface, #fff); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.2);
  }
  .menu button { width: 100%; text-align: left; border: 0; }
  .who { padding: 0.4rem 0.6rem; font-weight: 600; color: var(--db-muted, #4a5260); }
  @media (max-width: 700px) {
    .tabs { order: 3; flex: 1 1 100%; overflow-x: auto; }
    .name { display: none; }
  }
</style>
