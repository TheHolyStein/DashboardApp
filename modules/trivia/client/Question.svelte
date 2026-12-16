<script lang="ts">
  // The question with its answer buttons (or, once answered, the result). Shared by Tile and Detail.
  import type { ModuleApi, Translate } from '@dash/contract';
  import { InlineError } from '@dash/ui';
  import type { Mine, Snapshot } from '../manifest.js';

  let {
    data,
    mine,
    api,
    t,
    compact = false,
    onopen,
    onmine,
  }: { data: Snapshot; mine: Mine | undefined; api: ModuleApi; t: Translate; compact?: boolean; onopen?: () => void; onmine: (m: Mine) => void } = $props();

  let busy = $state(false);
  let failed = $state(false);

  async function pick(choice: number): Promise<void> {
    if (busy || mine?.answered) return;
    busy = true;
    failed = false;
    try {
      onmine(await api.post<Mine>('/answer', { qid: data.qid, choice }));
    } catch {
      failed = true; // e.g. 409: answered elsewhere or the question changed; reload own state
      try {
        onmine(await api.get<Mine>('/mine'));
      } catch {
        /* keep the error shown */
      }
    } finally {
      busy = false;
    }
  }
</script>

<div class="q">
  <p class="text" data-user>{data.question}</p>
  {#if mine?.answered}
    <p class="result" role="status">
      {#if mine.correct}{t('m.trivia.right', 'Correct!')}{:else}{t('m.trivia.wrong', 'Not quite.')}{/if}
      {#if mine.streak > 0}
        {t('m.trivia.streak', 'Streak:')} <span data-value>{mine.streak}</span>
      {/if}
    </p>
  {/if}
  {#if compact && !mine?.answered && onopen}
    <button type="button" class="open" onclick={() => onopen()}>{t('m.trivia.answerNow', 'Answer')}</button>
  {/if}
  {#if !compact || mine?.answered}
    <ul class:answered={mine?.answered}>
      {#each data.choices as choice, i (i)}
        {@const isMine = mine?.choice === i}
        {@const isRight = mine?.answered === true && mine.correctAnswer === choice}
        <li>
          <button type="button" disabled={busy || mine?.answered === true} class:right={isRight} class:mine={isMine} aria-pressed={mine?.answered ? isMine : undefined} onclick={() => void pick(i)}>
            <span data-user>{choice}</span>
            {#if isRight}<span class="tag">{t('m.trivia.tagRight', '(correct)')}</span>{:else if isMine}<span class="tag">{t('m.trivia.tagMine', '(your answer)')}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if failed}<InlineError message={t('m.trivia.failed', 'Could not save your answer.')} />{/if}
</div>

<style>
  .q { min-height: 0; }
  .text { margin: 0 0 0.3rem; font-weight: 600; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.3rem; }
  button {
    width: 100%; text-align: left; min-height: 2rem; padding: 0.25rem 0.5rem; cursor: pointer;
    color: var(--db-fg); background: var(--db-surface); border: 1px solid var(--db-border); border-radius: var(--db-radius, 6px); font: inherit;
  }
  button:focus-visible { outline: 2px solid var(--db-accent); outline-offset: 2px; }
  button:disabled { cursor: default; }
  button.right { border-color: var(--db-accent); border-width: 2px; }
  button.mine:not(.right) { text-decoration: line-through; }
  .tag { color: var(--db-muted); font-size: 0.85em; }
  .result { margin: 0 0 0.3rem; }
  @media (pointer: coarse) { button { min-height: 44px; } }
</style>
