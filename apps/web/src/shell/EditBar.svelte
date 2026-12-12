<script lang="ts">
  import { untrack } from 'svelte';
  import { Button, Icon } from '@dash/ui';
  import type { Layout } from '../lib/grid.js';
  import { t } from '../lib/i18n.js';
  import { pages } from '../lib/pages.svelte.js';
  import { session } from '../lib/session.svelte.js';
  import { catalogUi } from '../lib/ui-state.svelte.js';

  const HINT_KEY = 'dash:edit-hint';

  type Snap = { id: string; layout: Layout; mobileOrder: number };

  const owned = $derived(!!pages.current && pages.current.ownerId === session.me?.id);

  // Leaving for a page the user does not own ends edit mode (flushes pending saves).
  $effect(() => {
    if (pages.editing && pages.current && !owned) pages.setEditing(false);
  });

  // Layout as it was when edit mode started on this page (for Revert).
  let snapshot = $state<{ pageId: string; items: Snap[] } | null>(null);
  $effect(() => {
    const editing = pages.editing;
    const cur = pages.current;
    untrack(() => {
      if (!editing || !cur) {
        snapshot = null;
        return;
      }
      if (snapshot?.pageId === cur.id) return;
      snapshot = { pageId: cur.id, items: cur.instances.map((i) => ({ id: i.id, layout: { ...i.layout }, mobileOrder: i.mobileOrder })) };
    });
  });

  const changed = $derived.by(() => {
    const cur = pages.current;
    if (!snapshot || !cur || snapshot.pageId !== cur.id) return false;
    return snapshot.items.some((s) => {
      const i = cur.instances.find((x) => x.id === s.id);
      return !!i && (i.mobileOrder !== s.mobileOrder || i.layout.x !== s.layout.x || i.layout.y !== s.layout.y || i.layout.w !== s.layout.w || i.layout.h !== s.layout.h);
    });
  });

  function revert(): void {
    const snap = snapshot;
    const cur = pages.current;
    if (!snap || !cur || snap.pageId !== cur.id) return;
    const items = snap.items.filter((s) => cur.instances.some((i) => i.id === s.id)).map((s) => ({ id: s.id, layout: { ...s.layout }, mobileOrder: s.mobileOrder }));
    pages.saveLayout(cur.id, items);
  }

  function hintSeen(): boolean {
    try {
      return localStorage.getItem(HINT_KEY) === '1';
    } catch {
      return false;
    }
  }
  let hintDismissed = $state(hintSeen());
  function dismissHint(): void {
    hintDismissed = true;
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      /* private mode: the hint just shows again next visit */
    }
  }
</script>

{#if owned}
  <div class="bar" role="toolbar" aria-label={t('edit.toolbar', 'Page editing')}>
    {#if pages.editing}
      <Button variant="primary" data-edit onclick={() => (catalogUi.open = true)}>{t('edit.add', 'Add module')}</Button>
      <Button data-edit data-revert disabled={!changed} onclick={revert}>{t('edit.revert', 'Revert')}</Button>
      <Button
        data-focus-fallback
        onclick={() => {
          dismissHint();
          pages.setEditing(false);
        }}>{t('edit.done', 'Done')}</Button
      >
    {:else}
      <Button aria-label={t('edit.start', 'Edit page')} onclick={() => pages.setEditing(true)}>
        <Icon name="edit" /><span class="label">{t('edit.startLabel', 'Edit')}</span>
      </Button>
    {/if}
  </div>
  {#if pages.editing && !hintDismissed}
    <div class="hint" role="note" data-edit-hint>
      <p>{t('edit.hint', 'Drag a tile to move it, drag its corner handle to resize it, and press Done to save.')}</p>
      <Button onclick={dismissHint}>{t('edit.hintDismiss', 'Got it')}</Button>
    </div>
  {/if}
{/if}

<style>
  .bar { display: flex; gap: 0.5rem; justify-content: flex-end; padding: 0 var(--db-gap, 8px); }
  .label { margin-left: 0.35rem; }
  @media (max-width: 380px) { .label { display: none; } }
  .hint {
    display: flex; gap: 0.75rem; align-items: center; justify-content: space-between; margin: 0.5rem var(--db-gap, 8px);
    padding: 0.5rem 0.75rem; color: var(--db-fg, #15181d); background: var(--db-surface, #fff);
    border: var(--db-border, 1px solid #c9ced6); border-left: 4px solid var(--db-accent, #1f5fd1); border-radius: var(--db-radius, 8px);
  }
  .hint p { margin: 0; }
</style>
