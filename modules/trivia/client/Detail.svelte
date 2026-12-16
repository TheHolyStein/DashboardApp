<script lang="ts">
  import type { DetailProps } from '@dash/contract';
  import { Button, Empty, InlineError, formatDateTime } from '@dash/ui';
  import type { HistoryItem, Mine, Snapshot } from '../manifest.js';
  import Question from './Question.svelte';

  let { data, api, t, locale, close }: DetailProps<Snapshot> = $props();

  let mine = $state.raw<Mine | undefined>(undefined);
  let history = $state.raw<HistoryItem[] | undefined>(undefined);
  let historyFailed = $state(false);

  $effect(() => {
    void data?.date;
    void data?.answeredToday.length;
    let live = true;
    api.get<Mine>('/mine').then(
      (m) => live && (mine = m),
      () => live && (mine = undefined),
    );
    api.get<HistoryItem[]>('/history').then(
      (h) => {
        if (!live) return;
        history = h;
        historyFailed = false;
      },
      () => {
        if (live) historyFailed = true;
      },
    );
    return () => {
      live = false;
    };
  });
  const mineToday = $derived(mine && data && mine.date === data.date ? mine : undefined);
  const day = (iso: string): string => formatDateTime(`${iso}T12:00:00Z`, { timeZone: 'UTC', locale, style: 'weekdayDate' });
</script>

<section>
  <h2>{t('m.trivia.detail', 'Question of the day')}</h2>
  {#if data}
    <p class="meta"><span data-user>{data.category}</span> · <span data-value>{data.difficulty}</span></p>
    <Question {data} mine={mineToday} {api} {t} onmine={(m) => (mine = m)} />
    <h3>{t('m.trivia.scoreboard', 'Scoreboard (30 days)')}</h3>
    {#if data.scoreboard.length === 0}
      <Empty text={t('m.trivia.noScores', 'No correct answers yet.')} />
    {:else}
      <ol>
        {#each data.scoreboard as s (s.name)}
          <li>
            <span data-user>{s.name}</span>
            <span class="num"><span data-value>{s.correct30}</span> {t('m.trivia.correct', 'correct')}, {t('m.trivia.streakShort', 'streak')} <span data-value>{s.streak}</span></span>
          </li>
        {/each}
      </ol>
    {/if}
    {#if data.answeredToday.length > 0}
      <p class="meta">{t('m.trivia.answeredBy', 'Answered today:')} <span data-user>{data.answeredToday.join(', ')}</span></p>
    {/if}
  {:else}
    <Empty text={t('m.trivia.loading', 'Loading')} />
  {/if}
  <h3>{t('m.trivia.past', 'Last 7 days')}</h3>
  {#if historyFailed}
    <InlineError message={t('m.trivia.historyFailed', 'Could not load past questions.')} />
  {:else if history && history.length === 0}
    <Empty text={t('m.trivia.noPast', 'No past questions yet.')} />
  {:else if history}
    <ul class="past">
      {#each history as h (h.date)}
        <li>
          <span class="meta" data-value>{day(h.date)}</span>
          <p data-user>{h.question}</p>
          <p>{t('m.trivia.answerIs', 'Answer:')} <strong data-user>{h.correctAnswer}</strong>{#if h.myChoice !== null}
              {#if h.choices[h.myChoice] === h.correctAnswer}<span> ({t('m.trivia.youRight', 'you got it')})</span>{:else}<span> ({t('m.trivia.youWrong', 'you missed it')})</span>{/if}
            {/if}</p>
        </li>
      {/each}
    </ul>
  {/if}
  <Button onclick={() => close()}>{t('m.trivia.close', 'Close')}</Button>
</section>

<style>
  section { color: var(--db-fg); font-family: var(--db-font-body); }
  h2, h3 { font-family: var(--db-font-heading); }
  h3 { margin: 0.8rem 0 0.3rem; font-size: 1rem; }
  .meta { color: var(--db-muted); margin: 0.1rem 0; }
  ol, ul.past { list-style: none; margin: 0; padding: 0; }
  ol li { display: flex; justify-content: space-between; gap: 0.5rem; padding: 0.15rem 0; }
  .past li { padding: 0.3rem 0; border-bottom: 1px solid var(--db-border); }
  .past p { margin: 0.1rem 0; }
</style>
