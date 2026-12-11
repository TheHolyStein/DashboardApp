<script lang="ts">
  import { getContext, untrack } from 'svelte';
  import { Button } from '@dash/ui';
  import { clientModules } from '../generated/modules.js';
  import { grantLevel, loadClient, THEME_KEY, userFormat, type HostRegistry, type ThemeSeam } from '../lib/host.js';
  import { t } from '../lib/i18n.js';
  import { moduleApi } from '../lib/api.js';
  import { callModule, page as defaultPage, type PageStore } from '../lib/page.svelte.js';
  import { session } from '../lib/session.svelte.js';
  import { stream } from '../lib/stream.svelte.js';
  import { users } from '../lib/users.svelte.js';

  let { modules = clientModules, store = defaultPage }: { modules?: HostRegistry; store?: PageStore } = $props();

  const theme = getContext<ThemeSeam | undefined>(THEME_KEY);
  void theme;

  const moduleId = $derived(store.current?.moduleId ?? null);
  const entry = $derived(moduleId ? modules[moduleId] : undefined);

  // Once the module is known to be unusable (no page, no grant), leave the URL clean.
  $effect(() => {
    if (store.current && !entry?.manifest.page) untrack(() => store.drop());
  });
  $effect(() => {
    if (moduleId) void users.load();
  });

  let attempt = $state(0);
  const loading = $derived.by(() => {
    void attempt;
    if (!moduleId || !entry) return null;
    return loadClient(entry);
  });

  // The module-level snapshot (instance id `m:<moduleId>`) feeds the page.
  const snap = $derived(moduleId ? stream.snapshots[`m:${moduleId}`] : undefined);
  const level = $derived(moduleId && grantLevel(session.me?.grants, moduleId) === 'edit' ? ('edit' as const) : ('view' as const));
  const title = $derived(moduleId ? t(`module.${moduleId}.page`, entry?.manifest.page?.title ?? moduleId) : '');
</script>

{#if store.current && loading}
  <section class="page" data-region="module-page" data-module={moduleId} aria-label={title}>
    {#await loading}
      <div class="skeleton" role="status" aria-label={t('tile.loading', 'Loading')}></div>
    {:then loaded}
      {@const Body = loaded.client.page}
      {#if Body && moduleId}
        <svelte:boundary>
          <Body
            data={snap?.data ?? null}
            updatedAt={snap?.updatedAt ?? null}
            stale={snap?.stale ?? false}
            {level}
            api={moduleApi(moduleId)}
            {t}
            {...userFormat()}
            params={store.current.params}
            navigate={(p: Record<string, string>) => store.navigate(p)}
            users={users.list}
            me={session.me?.id ?? ''}
            call={callModule}
          />
          {#snippet failed(error, reset)}
            {@render failure(reset, error)}
          {/snippet}
        </svelte:boundary>
      {:else}
        {@render failure(() => attempt++, undefined)}
      {/if}
    {:catch}
      {@render failure(() => attempt++, undefined)}
    {/await}
  </section>
{/if}

{#snippet failure(retry: () => void, error: unknown)}
  <div class="failed" role="alert" data-failed="true">
    <p>{t('tile.failed', 'This module failed.')}</p>
    {#if import.meta.env.DEV && error}<pre class="err">{String(error)}</pre>{/if}
    <Button onclick={retry}>{t('tile.retry', 'Retry')}</Button>
  </div>
{/snippet}

<style>
  .page { padding: var(--db-gap, 8px) 0; color: var(--db-fg, #15181d); }
  .skeleton { min-height: 6rem; border-radius: var(--db-radius, 8px); background: var(--db-surface-2, #eef0f4); }
  .failed { display: grid; gap: 0.5rem; justify-items: start; padding: 1rem; background: var(--db-surface, #fff); border-radius: var(--db-radius, 8px); }
  .failed p { margin: 0; }
</style>
