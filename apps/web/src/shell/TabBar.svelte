<script lang="ts">
  import { Icon } from '@dash/ui';
  import { tick } from 'svelte';
  import { clientModules } from '../generated/modules.js';
  import type { HostRegistry } from '../lib/host.js';
  import { t } from '../lib/i18n.js';
  import { page as defaultPage, pageModules, type PageStore } from '../lib/page.svelte.js';

  const SLOTS = 4;
  let { modules = clientModules, store = defaultPage }: { modules?: HostRegistry; store?: PageStore } = $props();

  const list = $derived(pageModules(modules));
  const overflow = $derived(list.length > SLOTS);
  const shown = $derived(overflow ? list.slice(0, SLOTS) : list);
  const more = $derived(overflow ? list.slice(SLOTS) : []);
  const moreActive = $derived(more.some((m) => m.id === store.current?.moduleId));

  let moreOpen = $state(false);
  let moreButton = $state<HTMLButtonElement | null>(null);

  let moreRoot = $state<HTMLElement | null>(null);

  function closeMore(refocus: boolean): void {
    moreOpen = false;
    if (refocus) void tick().then(() => moreButton?.focus());
  }
  async function toggleMore(): Promise<void> {
    moreOpen = !moreOpen;
    if (!moreOpen) return;
    await tick();
    moreRoot?.querySelector<HTMLElement>('#tabbar-more button')?.focus();
  }
  function pick(id: string): void {
    const wasOpen = moreOpen;
    closeMore(wasOpen);
    store.open(id);
  }
  function home(): void {
    closeMore(false);
    store.drop();
  }
  function onKey(e: KeyboardEvent): void {
    if (moreOpen && e.key === 'Escape') {
      e.stopPropagation();
      closeMore(true);
    }
  }
  function onDocClick(e: MouseEvent): void {
    if (moreOpen && moreRoot && e.target instanceof Node && !moreRoot.contains(e.target)) closeMore(false);
  }
</script>

<svelte:document onclick={onDocClick} />

{#if list.length > 0}
  <nav class="tabbar" aria-label={t('shell.pages', 'Full pages')}>
    <button type="button" class="tab" aria-current={store.current ? undefined : 'page'} onclick={home}>
      <Icon name="home" /><span>{t('shell.home', 'Home')}</span>
    </button>
    {#each shown as m (m.id)}
      <button type="button" class="tab" aria-current={store.current?.moduleId === m.id ? 'page' : undefined} onclick={() => pick(m.id)}>
        <Icon name={m.icon} /><span>{t(`module.${m.id}.page`, m.title)}</span>
      </button>
    {/each}
    {#if overflow}
      <div class="more" bind:this={moreRoot} role="presentation" onkeydown={onKey}>
        <button
          bind:this={moreButton}
          type="button"
          class="tab"
          aria-expanded={moreOpen}
          aria-controls="tabbar-more"
          aria-haspopup="true"
          data-active={moreActive || undefined}
          onclick={() => void toggleMore()}
        >
          <Icon name="more" /><span>{t('shell.more', 'More')}</span>
        </button>
        {#if moreOpen}
          <ul id="tabbar-more" class="menu">
            {#each more as m (m.id)}
              <li>
                <button type="button" aria-current={store.current?.moduleId === m.id ? 'page' : undefined} onclick={() => pick(m.id)}>
                  <Icon name={m.icon} /><span>{t(`module.${m.id}.page`, m.title)}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}
  </nav>
{/if}

<style>
  .tabbar {
    position: fixed; inset: auto 0 0 0; z-index: 15; display: flex; justify-content: space-around;
    padding-bottom: env(safe-area-inset-bottom, 0); background: var(--db-surface, #fff); border-top: var(--db-border, 1px solid #c9ced6);
  }
  .tab, .menu button {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.15rem; min-height: 44px; min-width: 44px;
    padding: 0.35rem 0.5rem; font: inherit; font-size: 0.75rem; cursor: pointer; color: var(--db-fg, #15181d); background: transparent; border: 0;
  }
  .tab[aria-current='page'], .tab[data-active], .menu button[aria-current='page'] { color: var(--db-accent, #1f5fd1); font-weight: 600; }
  .more { position: relative; }
  .menu {
    position: absolute; right: 0; bottom: calc(100% + 6px); min-width: 10rem; margin: 0; padding: 0.25rem; list-style: none;
    background: var(--db-surface, #fff); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); box-shadow: 0 6px 24px rgba(0, 0, 0, 0.2);
  }
  .menu button { flex-direction: row; width: 100%; justify-content: flex-start; font-size: 0.9rem; gap: 0.5rem; }
</style>
