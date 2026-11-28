<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { Settings, Snapshot, WireItem } from '../manifest.js';
  import { countdownWords } from './format.js';

  // Read-only. The snapshot holds shared items only (it goes to every viewer of a shared page). The owner also sees their
  // own private items: their tile fetches them through the items route, the same settings applied.
  let { data, stale, t, locale, isOwner, api, settings }: TileProps<Snapshot, Settings> = $props();

  type Row = { id: string; title: string; days: number; turns: number | null; date: string };
  let own = $state.raw<Row[] | null>(null);

  async function loadOwn(): Promise<void> {
    try {
      const { items } = await api.get<{ items: WireItem[] }>('/items');
      own = items
        .filter((w) => w.days >= 0 && (settings.show === 'all' || (settings.show === 'birthdays' ? w.kind === 'birthday' : w.kind === 'countdown')))
        .slice(0, settings.max)
        .map((w) => ({ id: w.id, title: w.title, days: w.days, turns: w.turns, date: w.nextDate }));
    } catch {
      own = null; // the snapshot stays on screen; a failed fetch is not an error for a read-only tile
    }
  }

  $effect(() => {
    void data; // reload the owner's list whenever a new snapshot arrives
    if (isOwner) void loadOwn();
  });

  const rows = $derived<Row[] | undefined>(own ?? data?.items);
  const number = $derived(new Intl.NumberFormat(locale));
</script>

<section class:stale>
  <h3>{t('m.countdowns.title', 'Countdowns')}</h3>
  {#if rows && rows.length > 0}
    <ul>
      {#each rows as item (item.id)}
        {@const words = countdownWords(item.days, t)}
        <li>
          <span data-user>{item.title}</span>
          <span>
            {#if words.count === null}
              {words.label}
            {:else}
              <span data-value>{number.format(words.count)}</span> {words.label}
            {/if}
          </span>
          {#if item.turns !== null}
            <span>{t('m.countdowns.turns', 'turns')} <span data-value>{number.format(item.turns)}</span></span>
          {/if}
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
  section {
    display: flex;
    flex-direction: column;
    gap: 0.25em;
    min-height: 0;
    overflow: hidden;
  }
  h3 {
    margin: 0;
    font-size: 1em;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    overflow: hidden;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25em 0.75em;
    justify-content: space-between;
  }
  p {
    margin: 0;
  }
</style>
