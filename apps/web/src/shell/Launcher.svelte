<!-- App launcher menu (plan 08): lists the user's apps with their state; renders nothing when there are none. -->
<script lang="ts">
  import { tick, type Component } from 'svelte';
  import { Icon } from '@dash/ui';
  import { stream } from '../lib/stream.svelte.js';
  import { t } from '../lib/i18n.js';
  import Confirm from './Confirm.svelte';
  import { launcherStore, type AppError, type LauncherApp } from './launcher/state.svelte.js';

  let { store = launcherStore }: { store?: typeof launcherStore } = $props();

  let menuOpen = $state(false);
  let button = $state<HTMLButtonElement | null>(null);
  let root = $state<HTMLElement | null>(null);
  let confirmStop = $state<LauncherApp | null>(null);
  let now = $state(Date.now());
  const panelId = $props.id();

  // The server sends only a revision on `core:launcher`; every change refetches the list.
  $effect(() => {
    void stream.snapshots['core:launcher'];
    void store.refresh();
  });

  const waiting = $derived(store.apps.some((a) => a.state === 'starting'));
  $effect(() => {
    if (!waiting) return;
    now = Date.now();
    const h = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(h);
  });

  // The full-screen layer is a separate chunk, fetched when an app is opened.
  let Layer = $state.raw<Component<{ id: string; src: string; name: string; onClose: () => void; returnFocus: () => HTMLElement | null }> | null>(null);
  const openApp = $derived(store.apps.find((a) => a.id === store.openId && a.state === 'running'));
  $effect(() => {
    if (!openApp || Layer) return;
    void import('./launcher/AppLayer.svelte').then((m) => (Layer = m.default as typeof Layer));
  });
  // A reload or Back to a URL whose app is not running (any more): drop the parameter.
  $effect(() => {
    if (store.loaded && store.openId && !openApp) store.close();
  });

  const ERROR_TEXT: Record<AppError, (name: string) => string> = {
    timeout: (name) => t('launcher.timeout', '{name} did not become ready in time and was stopped.', { name }),
    'start-failed': (name) => t('launcher.startFailed', '{name} could not be started.', { name }),
    died: (name) => t('launcher.died', '{name} stopped unexpectedly.', { name }),
    'stop-failed': (name) => t('launcher.stopFailed', '{name} could not be stopped.', { name }),
  };
  const STATE_TEXT: Record<LauncherApp['state'], () => string> = {
    stopped: () => t('launcher.stopped', 'Stopped'),
    starting: () => t('launcher.starting', 'Starting'),
    running: () => t('launcher.running', 'Running'),
    stopping: () => t('launcher.stopping', 'Stopping'),
    failed: () => t('launcher.failed', 'Failed'),
  };

  const elapsed = (a: LauncherApp): number => (a.startedAt ? Math.max(0, Math.floor((now - Date.parse(a.startedAt)) / 1000)) : 0);

  function close(returnFocus = false): void {
    menuOpen = false;
    if (returnFocus) void tick().then(() => button?.focus());
  }
  function onKey(e: KeyboardEvent): void {
    if (menuOpen && e.key === 'Escape') {
      e.stopPropagation();
      close(true);
    }
  }
  function onDocClick(e: MouseEvent): void {
    if (menuOpen && root && e.target instanceof Node && !root.contains(e.target)) close();
  }
  function open(a: LauncherApp): void {
    close();
    store.open(a.id);
  }
</script>

<svelte:document onclick={onDocClick} />

{#if store.apps.length > 0}
  <div class="launcher" bind:this={root} onkeydown={onKey} role="presentation">
    <button
      bind:this={button}
      type="button"
      class="icon"
      aria-expanded={menuOpen}
      aria-controls={panelId}
      aria-label={t('launcher.menu', 'Apps')}
      onclick={() => (menuOpen = !menuOpen)}
    >
      <Icon name="launch" />
      {#if waiting}<span class="dot" aria-hidden="true"></span>{/if}
    </button>
    {#if menuOpen}
      <ul id={panelId} class="menu" aria-label={t('launcher.menu', 'Apps')}>
        {#each store.apps as a (a.id)}
          <li class="app" data-app={a.id}>
            <div class="head">
              <strong class="name">{a.name}</strong>
              <span class="state" data-state={a.state}>{STATE_TEXT[a.state]()}</span>
            </div>
            {#if a.state === 'starting'}
              <p role="status" class="note">
                {t('launcher.progress', 'Starting… {seconds} s of {max} s', { seconds: Math.min(elapsed(a), a.timeoutSec), max: a.timeoutSec })}
              </p>
            {/if}
            {#if a.minimalMode && (a.state === 'starting' || a.state === 'running')}
              <p class="note">{t('launcher.minimal', 'The dashboard is in minimal mode while this app runs.')}</p>
            {/if}
            {#if a.error}
              <p role="alert" class="err">{ERROR_TEXT[a.error](a.name)}</p>
            {/if}
            {#if store.actionError[a.id]}
              <p role="alert" class="err">
                {store.actionError[a.id] === 'stop'
                  ? t('launcher.stopRequestFailed', 'Could not send the stop request.')
                  : t('launcher.startRequestFailed', 'Could not send the start request.')}
              </p>
            {/if}
            <div class="row">
              {#if a.state === 'stopped' || a.state === 'failed'}
                <button type="button" onclick={() => void store.start(a.id)}>
                  {a.state === 'failed' ? t('launcher.retry', 'Retry') : t('launcher.start', 'Start')}
                </button>
              {/if}
              {#if a.state === 'running'}
                <button type="button" onclick={() => open(a)}>{t('launcher.open', 'Open')}</button>
              {/if}
              {#if a.state === 'running' || a.state === 'starting' || (a.state === 'failed' && a.unitMayRun)}
                <button type="button" onclick={() => (confirmStop = a)}>{t('launcher.stop', 'Stop')}</button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}

{#if confirmStop}
  {@const target = confirmStop}
  <Confirm
    title={t('launcher.stopTitle', 'Stop {name}?', { name: target.name })}
    message={t('launcher.stopMessage', 'The app is shut down; unsaved work in it may be lost.')}
    confirmLabel={t('launcher.stop', 'Stop')}
    onConfirm={() => {
      const id = target.id; // `target` follows `confirmStop`, so read it before clearing
      confirmStop = null;
      void store.stop(id);
    }}
    onCancel={() => (confirmStop = null)}
  />
{/if}

{#if openApp && Layer}
  <Layer id={openApp.id} src={store.appUrl(openApp.id)} name={openApp.name} onClose={() => store.close()} returnFocus={() => button} />
{/if}

<style>
  .launcher { position: relative; }
  .icon, .menu button {
    font: inherit; color: var(--db-fg, #15181d); background: transparent; cursor: pointer; padding: 0.4rem 0.6rem;
    border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
  }
  .icon { position: relative; }
  @media (pointer: coarse) { .icon, .menu button { min-height: 44px; } .icon { min-width: 44px; } }
  .dot { position: absolute; top: 3px; right: 3px; width: 8px; height: 8px; border-radius: 50%; background: var(--db-focus, #1f5fd1); }
  .menu {
    position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; width: min(20rem, calc(100vw - 1rem)); margin: 0; padding: 0.25rem;
    list-style: none; background: var(--db-surface, #fff); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.2);
  }
  .app { padding: 0.5rem; }
  .app + .app { border-top: var(--db-border, 1px solid #c9ced6); }
  .head { display: flex; justify-content: space-between; gap: 0.5rem; }
  .state { color: var(--db-muted, #4a5260); font-size: 0.9em; }
  .note { margin: 0.35rem 0 0; font-size: 0.85em; color: var(--db-muted, #4a5260); }
  .err { margin: 0.35rem 0 0; font-size: 0.85em; color: var(--db-fg); border-left: 3px solid var(--db-crit, #b3261e); padding-left: 0.5em; }
  .row { display: flex; gap: 0.5rem; margin-top: 0.5rem; }
  @media (prefers-reduced-motion: no-preference) { .dot { animation: pulse 1.2s ease-in-out infinite; } }
  @keyframes pulse { 50% { opacity: 0.3; } }
</style>
