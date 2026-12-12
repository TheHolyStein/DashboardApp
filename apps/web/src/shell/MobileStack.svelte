<script lang="ts">
  import { GRID_ROW_PX } from '@dash/contract';
  import { clientModules } from '../generated/modules.js';
  import { detectSwipe, sortForMobile, SWIPE_IGNORE_SELECTOR, type ModuleRegistry } from '../lib/grid.js';
  import { t } from '../lib/i18n.js';
  import { pages, type Page } from '../lib/pages.svelte.js';
  import { session } from '../lib/session.svelte.js';
  import TileSlot from './TileSlot.svelte';

  let { page, modules = clientModules }: { page: Page; modules?: ModuleRegistry } = $props();

  const MIN_TILE_PX = GRID_ROW_PX;
  const ordered = $derived(sortForMobile(page.instances));

  let start: { x: number; y: number; id: number } | null = null;

  function down(e: PointerEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    start = target?.closest(SWIPE_IGNORE_SELECTOR) ? null : { x: e.clientX, y: e.clientY, id: e.pointerId };
  }
  function up(e: PointerEvent): void {
    const s = start;
    start = null;
    if (!s || e.pointerId !== s.id) return; // a second pointer must not change the page
    const dir = detectSwipe(e.clientX - s.x, e.clientY - s.y);
    if (dir === 'next') pages.next();
    else if (dir === 'prev') pages.prev();
  }
  function cancel(): void {
    start = null;
  }

  // Edit mode: reorder without drag (the grid is wide-only). Order is `mobileOrder`, saved through the layout path.
  const canReorder = $derived(pages.editing && page.ownerId === session.me?.id);
  function move(id: string, d: -1 | 1): void {
    const ids = ordered.map((i) => i.id);
    const from = ids.indexOf(id);
    const to = from + d;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to]!, ids[from]!];
    pages.saveLayout(
      page.id,
      page.instances.map((i) => ({ id: i.id, layout: i.layout, mobileOrder: ids.indexOf(i.id) })),
    );
  }
  const nameOf = (moduleId: string): string => {
    const m = modules[moduleId]?.manifest;
    return m ? t(`module.${m.id}.name`, m.name) : moduleId;
  };

  // Pull to refresh (touch only): drag down from the top of the page, release past the threshold.
  const PULL_THRESHOLD = 70;
  let pullFrom: number | null = null;
  let pull = $state(0);
  let refreshing = $state(false);
  const atTop = (): boolean => (document.scrollingElement?.scrollTop ?? window.scrollY) <= 0;

  function touchStart(e: TouchEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    pullFrom = e.touches.length === 1 && atTop() && !refreshing && !target?.closest(SWIPE_IGNORE_SELECTOR) ? (e.touches[0]?.clientY ?? null) : null;
  }
  function touchMove(e: TouchEvent): void {
    if (pullFrom === null) return;
    const dy = (e.touches[0]?.clientY ?? pullFrom) - pullFrom;
    pull = dy > 0 ? Math.min(dy, PULL_THRESHOLD * 1.5) : 0;
  }
  async function touchEnd(): Promise<void> {
    const go = pullFrom !== null && pull >= PULL_THRESHOLD;
    pullFrom = null;
    pull = 0;
    if (!go) return;
    refreshing = true;
    try {
      await pages.load();
    } finally {
      refreshing = false;
    }
  }
  function touchCancel(): void {
    pullFrom = null;
    pull = 0;
  }
</script>

<div
  class="stack"
  role="presentation"
  onpointerdown={down}
  onpointerup={up}
  onpointercancel={cancel}
  ontouchstart={touchStart}
  ontouchmove={touchMove}
  ontouchend={() => void touchEnd()}
  ontouchcancel={touchCancel}
>
  {#if pull > 0 || refreshing}
    <div class="ptr" role="status" data-pull-indicator data-ready={pull >= PULL_THRESHOLD} style:height="{refreshing ? 40 : pull / 2}px">
      {refreshing ? t('pages.refreshing', 'Refreshing…') : pull >= PULL_THRESHOLD ? t('pages.releaseRefresh', 'Release to refresh') : t('pages.pullRefresh', 'Pull to refresh')}
    </div>
  {/if}
  {#each ordered as inst, idx (inst.id)}
    <div class="cell" data-item-id={inst.id} style:height="{Math.max(MIN_TILE_PX, inst.layout.h * GRID_ROW_PX)}px" style:--cell-h="{Math.max(MIN_TILE_PX, inst.layout.h * GRID_ROW_PX)}px">
      <TileSlot instance={inst} {page} {modules} />
      {#if canReorder}
        <div class="move" data-no-swipe>
          <button type="button" data-edit data-move="up" disabled={idx === 0} aria-label={t('tile.moveUp', 'Move {name} up', { name: nameOf(inst.moduleId) })} onclick={() => move(inst.id, -1)}>▲</button>
          <button type="button" data-edit data-move="down" disabled={idx === ordered.length - 1} aria-label={t('tile.moveDown', 'Move {name} down', { name: nameOf(inst.moduleId) })} onclick={() => move(inst.id, 1)}>▼</button>
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .stack { display: flex; flex-direction: column; gap: var(--db-gap, 8px); touch-action: pan-y; min-height: 60vh; }
  /* Off-screen tiles skip layout/paint; the explicit inline height doubles as the intrinsic size, so scrolling stays stable. */
  .cell { flex: none; position: relative; content-visibility: auto; contain-intrinsic-size: auto var(--cell-h); }
  .move { position: absolute; bottom: 4px; right: 4px; z-index: 2; display: flex; gap: 4px; }
  .move button {
    font: inherit; min-width: 2.75rem; min-height: 2.75rem; cursor: pointer; color: var(--db-fg, #15181d); background: var(--db-surface, #fff);
    border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px);
  }
  .move button:disabled { opacity: 0.4; cursor: default; }
  .ptr {
    display: flex; align-items: center; justify-content: center; overflow: hidden; color: var(--db-muted, #4a5260); font-size: 0.9em;
    transition: height 120ms ease-out;
  }
  @media (prefers-reduced-motion: reduce) { .ptr { transition: none; } }
</style>
