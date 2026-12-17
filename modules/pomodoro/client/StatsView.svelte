<script lang="ts">
  // Today against the goal, the goal streak, 14 days of focus minutes and 7 days of minutes per label.
  import { Chart, Empty } from '@dash/ui';
  import type { Translate } from '@dash/contract';
  import type { Stats } from '../manifest.js';

  let { stats, t, locale, timeZone }: { stats: Stats; t: Translate; locale: string; timeZone: string } = $props();

  const points = $derived(stats.days.map((d): [number, number] => [Date.parse(`${d.date}T12:00:00Z`) / 1000, d.minutes]));
</script>

<div class="stats">
  <h3>{t('m.pomodoro.stats', 'Stats')}</h3>
  <p><span>{t('m.pomodoro.today', 'Today')}</span> <span data-value>{stats.today.rounds}/{stats.today.goal}</span></p>
  <p><span>{t('m.pomodoro.streak', 'Goal streak (days)')}</span> <span data-value>{stats.streak}</span></p>
  <Chart
    kind="bar"
    series={[{ label: t('m.pomodoro.minutes', 'Focus minutes'), points }]}
    unit=" min"
    height={120}
    {locale}
    {timeZone}
    ariaLabel={t('m.pomodoro.chart', 'Focus minutes per day, last 14 days')}
  />
  <h4>{t('m.pomodoro.byLabel', 'Minutes per label, last 7 days')}</h4>
  {#if stats.labels.length === 0}
    <Empty text={t('m.pomodoro.noLabels', 'No labeled rounds yet.')} />
  {:else}
    <ul>
      {#each stats.labels as l (l.label)}
        <li><span data-user>{l.label}</span> <span data-value>{l.minutes} min</span></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .stats {
    display: grid;
    gap: 0.4rem;
  }
  h3,
  h4,
  p {
    margin: 0;
  }
  h3 {
    font-size: 0.95rem;
    font-weight: 600;
  }
  h4 {
    font-size: 0.9rem;
    font-weight: 600;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.2rem;
  }
  li {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
  }
</style>
