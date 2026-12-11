<script lang="ts">
  import { Icon } from '@dash/ui';
  import { clientModules } from '../generated/modules.js';
  import type { HostRegistry } from '../lib/host.js';
  import { t } from '../lib/i18n.js';
  import { page as defaultPage, pageModules, type PageStore } from '../lib/page.svelte.js';

  let { modules = clientModules, store = defaultPage }: { modules?: HostRegistry; store?: PageStore } = $props();
  const list = $derived(pageModules(modules));
</script>

{#if list.length > 0}
  <nav class="pagebuttons" aria-label={t('shell.pages', 'Full pages')}>
    {#each list as m (m.id)}
      {@const active = store.current?.moduleId === m.id}
      <button type="button" class="pb" aria-current={active ? 'page' : undefined} onclick={() => store.open(m.id)}>
        <Icon name={m.icon} /><span>{t(`module.${m.id}.page`, m.title)}</span>
      </button>
    {/each}
  </nav>
{/if}

<style>
  .pagebuttons { display: flex; gap: 0.25rem; }
  .pb {
    display: inline-flex; align-items: center; gap: 0.35rem; font: inherit; cursor: pointer; padding: 0.4rem 0.6rem;
    color: var(--db-fg, #15181d); background: transparent; border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
  }
  .pb[aria-current='page'] { background: var(--db-surface, #fff); border-color: var(--db-accent, #1f5fd1); font-weight: 600; }
  @media (pointer: coarse) { .pb { min-height: 44px; } }
</style>
