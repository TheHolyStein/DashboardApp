<script lang="ts">
  import { clientModules } from '../generated/modules.js';
  import { onMount, type Component } from 'svelte';
  import { viewport } from '../lib/narrow.svelte.js';
  import { offline } from '../lib/offline.svelte.js';
  import { page, pageModules } from '../lib/page.svelte.js';
  import { pages } from '../lib/pages.svelte.js';
  import { rememberTheme } from '../lib/prefs.js';
  import { session } from '../lib/session.svelte.js';
  import { stream } from '../lib/stream.svelte.js';
  import { settingsArea } from '../lib/ui-state.svelte.js';
  import BackgroundHost from '../theme/BackgroundHost.svelte';
  import { t } from '../lib/i18n.js';
  import { sceneEnv } from '../theme/env.svelte.js';
  import Banners from './Banners.svelte';
  import Catalog from './Catalog.svelte';
  import DetailHost from './DetailHost.svelte';
  import NotificationToasts from './NotificationToasts.svelte';
  import PageHost from './PageHost.svelte';
  import PageTabs from './PageTabs.svelte';
  import Pages from './Pages.svelte';
  import Shortcuts from './Shortcuts.svelte';
  import SettingsDialog from './SettingsDialog.svelte';
  import TabBar from './TabBar.svelte';
  import TopBar from './TopBar.svelte';

  /** The user's first weather / moon snapshot data (those modules may not exist: then nothing is bound). */
  function firstData(moduleId: string): unknown {
    for (const p of pages.list) {
      for (const i of p.instances) {
        if (i.moduleId !== moduleId) continue;
        const s = stream.snapshots[i.id];
        if (s?.data !== undefined && s.data !== null) return s.data;
      }
    }
    return undefined;
  }

  const tabBarShown = $derived(viewport.narrow && pageModules(clientModules).length > 0);

  // A deep link to a page the user cannot open leaves no `?p=` behind.
  $effect(() => {
    if (session.me) page.dropIfUnavailable();
  });

  // A hash link would change the URL (the router owns it): move focus instead.
  function skip(e: MouseEvent): void {
    e.preventDefault();
    document.getElementById('main-content')?.focus();
  }

  onMount(() => {
    sceneEnv.bindSnapshots(() => ({ weather: firstData('weather'), moon: firstData('moon') }));
    return () => sceneEnv.bindSnapshots(null);
  });

  // The sign-in screen is themed with what was used last on this device.
  $effect(() => {
    const prefs = session.me?.prefs;
    if (prefs && !offline.restored) rememberTheme(prefs);
  });

  // The page layout changes what offline start can show.
  $effect(() => {
    void pages.list;
    offline.markDirty();
  });

  // The settings area (settings, admin screens, QR code) is fetched on first open.
  let SettingsArea = $state.raw<Component | null>(null);
  $effect(() => {
    if (settingsArea.open && !SettingsArea) void import('./SettingsArea.svelte').then((m) => (SettingsArea = m.default));
  });
</script>

<a class="skip" href="#main-content" onclick={skip}>{t('shell.skip', 'Skip to content')}</a>
<BackgroundHost background={pages.current?.background ?? null} page={pages.currentId ?? undefined} />
<Banners />
<main id="main-content" tabindex="-1" class="signed-in" data-region="shell-content" style:padding-bottom={tabBarShown ? '4.5rem' : undefined}>
  <TopBar><PageTabs /></TopBar>
  {#if page.current}<PageHost />{:else}<Pages />{/if}
  <DetailHost />
  <SettingsDialog />
  <Catalog />
  {#if SettingsArea}<SettingsArea />{/if}
  {#if tabBarShown}<TabBar />{/if}
</main>
<NotificationToasts />
<Shortcuts />

<style>
  /* No background here: the theme's layer sits at z-index -1 behind this. */
  .skip { position: absolute; left: 0.5rem; top: -4rem; z-index: 100; padding: 0.5rem 1rem; color: var(--db-fg, #15181d); background: var(--db-surface, #fff); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); }
  .skip:focus { top: 0.5rem; }
  .signed-in:focus { outline: none; }
  .signed-in { padding: 0 0.5rem 1rem; background: transparent; }
</style>
