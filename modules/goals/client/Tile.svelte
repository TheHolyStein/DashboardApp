<script lang="ts">
  // Goals tile: the top goals as progress bars with percent and pace. Read-only; editing happens in the detail view.
  import type { TileProps } from '@dash/contract';
  import { Empty } from '@dash/ui';
  import type { GoalList, Settings, Snapshot } from '../manifest.js';
  import Bar from './Bar.svelte';
  import Status from './Status.svelte';

  let { data, t, locale, size, isOwner, api }: TileProps<Snapshot, Settings> = $props();

  // The pushed snapshot holds only goals marked shared (it reaches every viewer of a shared page). The owner reads the
  // full list, private goals included, through the caller-scoped route, again whenever the snapshot revision changes.
  let list = $state.raw<GoalList | undefined>(undefined);
  $effect(() => {
    if (!isOwner || !data) return;
    void data.rev;
    void data.date;
    let alive = true;
    void api.get<GoalList>('/goals').then(
      (res) => {
        if (alive) list = res;
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  });
  const source = $derived(isOwner && list ? list.goals : (data?.goals ?? []));
  const nf = $derived(new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }));
  const rows = $derived(Math.max(1, Math.min(6, Math.floor((size?.h ?? 2) * 1.5))));
  const goals = $derived(source.slice(0, rows));
</script>

<section class="goals">
  <h3>{t('m.goals.title', 'Goals')}</h3>
  {#if data}
    {#if goals.length === 0}
      <Empty text={t('m.goals.none', 'No goals yet.')} />
    {:else}
      <ul>
        {#each goals as g (g.id)}
          <li>
            <div class="head">
              <span class="name" data-user>{g.title}</span>
              {#if !g.mine}<span class="who" data-user>{g.ownerName}</span>{/if}
              <span class="pct" data-value>{nf.format(g.percent)}%</span>
            </div>
            <Bar percent={g.percent} expected={g.target > 0 ? (g.expected / g.target) * 100 : 0} label={g.title} done={g.done} />
            <Status goal={g} {t} {locale} />
          </li>
        {/each}
      </ul>
    {/if}
  {:else}
    <p>{t('m.goals.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .goals { height: 100%; overflow: auto; min-height: 0; color: var(--db-fg); font-family: var(--db-font-body); }
  h3 { margin: 0 0 0.25rem; font-family: var(--db-font-heading); font-size: 1rem; }
  p { margin: 0.15rem 0; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
  li { display: grid; gap: 0.15rem; }
  .head { display: flex; gap: 0.4rem; align-items: baseline; }
  .name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .who { color: var(--db-muted); font-size: 0.8em; }
  .pct { margin-left: auto; }
</style>
