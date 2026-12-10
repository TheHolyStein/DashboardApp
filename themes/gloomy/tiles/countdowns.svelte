<script lang="ts">
  // Days scratched into the wall: tally marks up to thirty days, a numeral beyond. Read-only like the module's own tile.
  import { untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { newer } from '@dash/ui/theme-tiles';
  import { tallyGroups } from './tally.js';

  interface Row { id: string; title: string; days: number; turns: number | null }
  interface Own extends Row { kind: string }
  interface List<T> { epoch: string; rev: number; items: T[] }
  let { data: pushed, stale, t, locale, isOwner, api, settings }: TileProps<List<Row>, { max: number; show: 'all' | 'birthdays' | 'countdowns' }> = $props();

  // A snapshot older than the one on screen (a late or reordered push) is ignored.
  let data = $state.raw(untrack(() => pushed));
  $effect.pre(() => {
    const next = pushed;
    if (next) untrack(() => (data = newer(data, next)));
  });

  // The snapshot holds shared items only; the owner's tile adds their private ones through the items route.
  let held = $state.raw<List<Own> | null>(null);
  async function loadOwn(): Promise<void> {
    try {
      held = newer(held, await api.get<List<Own>>('/items'));
    } catch {
      // the list on screen stays
    }
  }
  $effect(() => {
    void data;
    if (isOwner) untrack(() => void loadOwn());
  });

  const wanted = $derived({ all: null, birthdays: 'birthday', countdowns: 'countdown' }[settings.show] ?? null);
  const rows = $derived<Row[] | undefined>(held ? held.items.filter((i) => i.days >= 0 && (wanted === null || i.kind === wanted)).slice(0, settings.max) : data?.items);
  const number = $derived(new Intl.NumberFormat(locale));
  /** Four upright strokes and one across; a bundle is 20 wide. */
  const strokes = (groups: number[]): string =>
    groups.map((n, g) => Array.from({ length: Math.min(n, 4) }, (_, i) => `M${g * 20 + 2 + i * 4} ${i % 2 ? 2 : 1}l.6 ${i % 2 ? 11 : 12}`).join('') + (n === 5 ? `M${g * 20} 10L${g * 20 + 17} 4` : '')).join('');
</script>

<section class:stale>
  {#if rows && rows.length > 0}
    <ul>
      {#each rows as item (item.id)}
        {@const groups = tallyGroups(item.days)}
        <li>
          <span class="title"><span data-user>{item.title}</span>{#if item.turns !== null}<span class="turns">{t('m.countdowns.turns', 'turns')} <span data-value>{number.format(item.turns)}</span></span>{/if}</span>
          {#if groups && item.days > 1}
            <svg data-tally viewBox={`-1 0 ${groups.length * 20} 14`} style:width={`${groups.length * 1.25}rem`} aria-hidden="true"><path d={strokes(groups)} /></svg>
          {/if}
          <span class="days" class:far={!groups}>
            {#if item.days === 0}{t('m.countdowns.today', 'Today')}{:else if item.days === 1}{t('m.countdowns.tomorrow', 'Tomorrow')}{:else}<span class="n" data-value>{number.format(item.days)}</span> {t('m.countdowns.days', 'days')}{/if}
          </span>
        </li>
      {/each}
    </ul>
  {:else if rows}
    <p>{t('m.countdowns.empty', 'Nothing coming up')}</p>
  {:else}
    <p>{t('m.countdowns.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  section { width: 100%; height: 100%; overflow: auto; scrollbar-width: none; }
  .stale { opacity: 0.7; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: 0.75rem; line-height: 1.3; }
  li + li { border-top: 1px solid var(--db-border-color); }
  p { margin: 0; }
  .title { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .turns { margin-left: 0.5rem; }
  .turns, .days { font-size: 0.85rem; color: var(--db-muted); white-space: nowrap; }
  svg { flex: none; height: 0.9rem; fill: none; stroke: var(--db-accent); stroke-width: 1.1; stroke-linecap: round; }
  .far .n { font-size: 1.35rem; color: var(--db-fg); font-variant-numeric: lining-nums; }
</style>
