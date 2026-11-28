<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { Settings, Snapshot } from '../manifest.js';
  import { countdownWords } from './format.js';

  // Read-only: the snapshot is the owner's soonest items, so the same tile is right on a shared page.
  let { data, stale, t, locale }: TileProps<Snapshot, Settings> = $props();

  const number = $derived(new Intl.NumberFormat(locale));
</script>

<section class:stale>
  <h3>{t('m.countdowns.title', 'Countdowns')}</h3>
  {#if data && data.items.length > 0}
    <ul>
      {#each data.items as item (item.id)}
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
  {:else if data}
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
