<script lang="ts">
  // The pet, its three stat bars and the action buttons. Used by the tile and the detail pane.
  import { untrack } from 'svelte';
  import { Button, InlineError, serial } from '@dash/ui';
  import type { ModuleApi, Translate } from '@dash/contract';
  import type { Snapshot } from '../manifest.js';
  import { ACTION_TYPES, type ActionType } from '../pet.js';
  import PetArt from './PetArt.svelte';
  import { useClock } from './clock.svelte.js';
  import { actionLabel, levelNow, moodLabel, moodNow, statsNow, waitMinutes } from './view.js';

  let {
    data,
    canEdit,
    api,
    t,
    compact = false,
    onsnapshot,
    clock,
  }: {
    data: Snapshot;
    canEdit: boolean;
    api: ModuleApi;
    t: Translate;
    compact?: boolean;
    onsnapshot?: (s: Snapshot) => void;
    clock?: () => number;
  } = $props();

  let held = $state.raw<Snapshot>(untrack(() => data));
  $effect.pre(() => {
    const next = data;
    untrack(() => {
      held = next;
    });
  });

  const tick = useClock(() => (clock ? clock() : new Date().getTime()));
  const nowMs = $derived(tick.now);
  const stats = $derived(statsNow(held, nowMs));
  const mood = $derived(moodNow(held, nowMs));
  const level = $derived(levelNow(held));

  const bars = $derived([
    { key: 'hunger', label: t('m.pet.stat.hunger', 'Fullness'), value: Math.round(stats.hunger) },
    { key: 'happiness', label: t('m.pet.stat.happiness', 'Happiness'), value: Math.round(stats.happiness) },
    { key: 'energy', label: t('m.pet.stat.energy', 'Energy'), value: Math.round(stats.energy) },
  ]);

  let busy = $state(false);
  let failed = $state(false);
  let lastType: ActionType = 'feed';
  const send = serial(async (type: ActionType): Promise<void> => {
    busy = true;
    failed = false;
    lastType = type;
    try {
      held = await api.post<Snapshot>('/action', { type });
      onsnapshot?.(held);
    } catch {
      failed = true; // a svelte:boundary does not catch async errors
    } finally {
      busy = false;
    }
  });
</script>

<div class="care" class:compact>
  <div class="art">
    <PetArt species={held.species} {mood} label={t('m.pet.artLabel', '{name} looks {mood}', { name: held.name, mood: moodLabel(mood, t) })} />
  </div>
  <div class="side">
    <p class="head">
      <strong data-user>{held.name}</strong>
      <span class="muted">{t('m.pet.level', 'Level {level}', { level: level.level })} · {moodLabel(mood, t)}</span>
    </p>
    <ul class="bars">
      {#each bars as b (b.key)}
        <li>
          <span class="lbl">{b.label}</span>
          <span class="track" role="progressbar" aria-label={b.label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={b.value}>
            <span class="fill" class:low={b.value < 25} style:width="{b.value}%"></span>
          </span>
          <span class="num" data-value>{b.value}</span>
        </li>
      {/each}
    </ul>
    {#if canEdit}
      <div class="actions" data-edit>
        {#each ACTION_TYPES as type (type)}
          {@const wait = waitMinutes(held, type, nowMs)}
          <Button size="sm" {busy} disabled={wait > 0} onclick={() => void send(type)}>
            {actionLabel(type, t)}{#if wait > 0}<span class="wait" data-value> {t('m.pet.wait', '{min} min', { min: wait })}</span>{/if}
          </Button>
        {/each}
      </div>
    {/if}
    {#if failed}<InlineError message={t('m.pet.failed', 'Could not save.')} onretry={() => send(lastType)} />{/if}
  </div>
</div>

<style>
  .care {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.5rem 1rem;
    color: var(--db-fg);
  }
  .art {
    flex: 0 1 8rem;
    min-width: 5rem;
  }
  .compact .art {
    flex-basis: 6rem;
  }
  .side {
    flex: 1 1 10rem;
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }
  p {
    margin: 0;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.5rem;
    align-items: baseline;
  }
  .muted {
    color: var(--db-muted);
    font-size: 0.85rem;
  }
  .bars {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
  }
  .bars li {
    display: grid;
    grid-template-columns: 5.5rem 1fr 2rem;
    gap: 0.4rem;
    align-items: center;
    font-size: 0.8rem;
  }
  .compact .bars li {
    grid-template-columns: 4.5rem 1fr 1.8rem;
  }
  .track {
    display: block;
    height: 0.5rem;
    border-radius: 999px;
    background: var(--db-surface-2);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: var(--db-accent);
    transition: width 0.4s ease;
  }
  .fill.low {
    background: var(--db-warn);
  }
  .num {
    text-align: right;
    color: var(--db-muted);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .wait {
    color: var(--db-muted);
    font-size: 0.75rem;
  }
  @media (prefers-reduced-motion: reduce) {
    .fill {
      transition: none;
    }
  }
  @media (pointer: coarse) {
    .actions :global(button) {
      min-height: 44px;
    }
  }
</style>
