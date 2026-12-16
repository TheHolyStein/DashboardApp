<script lang="ts">
  // The running game: totals with the leader marked, a rounds grid (one input per player per round, Enter saves), edit and
  // delete a round, finish, abandon. Edit controls carry data-edit and exist only at level edit.
  import { Button, ConfirmButton, UserChip } from '@dash/ui';
  import type { Translate } from '@dash/contract';
  import type { WireGame } from '../manifest.js';
  import { parseScore } from './model.js';

  type Props = {
    game: WireGame;
    canEdit: boolean;
    busy: boolean;
    t: Translate;
    locale: string;
    onround: (scores: Record<string, number>) => Promise<boolean>;
    onedit: (roundId: string, scores: Record<string, number>) => Promise<boolean>;
    ondelete: (roundId: string) => void;
    onfinish: () => void;
    onabandon: () => void;
  };
  let { game, canEdit, busy, t, locale, onround, onedit, ondelete, onfinish, onabandon }: Props = $props();

  const number = $derived(new Intl.NumberFormat(locale));
  const order = $derived(
    [...game.players].sort((a, b) => (game.rule === 'high' ? 1 : -1) * ((game.totals[b.key] ?? 0) - (game.totals[a.key] ?? 0))),
  );

  let draft = $state<Record<string, string>>({});
  let editing = $state<string | null>(null);
  let bad = $state(false);

  const blank = (): Record<string, string> => Object.fromEntries(game.players.map((p) => [p.key, '']));
  $effect(() => {
    if (Object.keys(draft).length === 0) draft = blank();
  });

  function collect(): Record<string, number> | null {
    const out: Record<string, number> = {};
    for (const p of game.players) {
      const n = parseScore(draft[p.key] ?? '');
      if (n === null) return null;
      out[p.key] = n;
    }
    return out;
  }

  async function submit(): Promise<void> {
    const scores = collect();
    bad = scores === null;
    if (!scores) return;
    const ok = editing ? await onedit(editing, scores) : await onround(scores);
    if (ok) {
      editing = null;
      draft = blank();
    }
  }

  function startEdit(id: string): void {
    const round = game.rounds.find((r) => r.id === id);
    if (!round) return;
    editing = id;
    draft = Object.fromEntries(game.players.map((p) => [p.key, String(round.scores[p.key] ?? 0)]));
  }
  function cancelEdit(): void {
    editing = null;
    draft = blank();
    bad = false;
  }
</script>

<section>
  <h3>
    <span data-user>{game.name}</span>
    <small>{game.rule === 'high' ? t('m.scoreboard.ruleHighShort', 'highest wins') : t('m.scoreboard.ruleLowShort', 'lowest wins')}</small>
  </h3>

  <ol class="totals" aria-label={t('m.scoreboard.totals', 'Totals')}>
    {#each order as p (p.key)}
      <li data-leader={game.leaders.includes(p.key) ? 'true' : undefined}>
        <span data-user><UserChip id={p.userId} name={p.name} size="sm" /></span>
        <span class="name" data-user>{p.name}</span>
        {#if game.leaders.includes(p.key)}<span class="badge">{t('m.scoreboard.leader', 'Leader')}</span>{/if}
        <strong data-value>{number.format(game.totals[p.key] ?? 0)}</strong>
      </li>
    {/each}
  </ol>

  <div class="scroll">
    <table>
      <caption class="sr">{t('m.scoreboard.rounds', 'Rounds')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('m.scoreboard.round', 'Round')}</th>
          {#each game.players as p (p.key)}<th scope="col" data-user>{p.name}</th>{/each}
          <th scope="col"><span class="sr">{t('m.scoreboard.actions', 'Actions')}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each game.rounds as rd (rd.id)}
          <tr data-editing={editing === rd.id ? 'true' : undefined}>
            <th scope="row" data-value>{rd.n}</th>
            {#each game.players as p (p.key)}<td data-value>{number.format(rd.scores[p.key] ?? 0)}</td>{/each}
            <td>
              {#if canEdit}
                <span class="actions" data-edit>
                  <Button size="sm" variant="ghost" type="button" onclick={() => startEdit(rd.id)}>{t('m.scoreboard.editRound', 'Edit')}</Button>
                  <ConfirmButton
                    size="sm"
                    label={t('m.scoreboard.delete', 'Delete')}
                    confirmLabel={t('m.scoreboard.deleteSure', 'Delete?')}
                    ariaLabel={t('m.scoreboard.deleteRound', 'Delete round')}
                    onconfirm={() => ondelete(rd.id)}
                  />
                </span>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  {#if canEdit}
    <form
      data-edit
      onsubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h4>
        {#if editing}
          {t('m.scoreboard.editingRound', 'Edit round')} <span data-value>{game.rounds.find((r) => r.id === editing)?.n ?? ''}</span>
        {:else}
          {t('m.scoreboard.newRound', 'New round')} <span data-value>{game.rounds.length + 1}</span>
        {/if}
      </h4>
      <div class="grid">
        {#each game.players as p (p.key)}
          <label>
            <span data-user>{p.name}</span>
            <input type="text" inputmode="numeric" placeholder="0" autocomplete="off" bind:value={draft[p.key]} data-score />
          </label>
        {/each}
      </div>
      {#if bad}<p role="alert">{t('m.scoreboard.badScore', 'Scores must be whole numbers.')}</p>{/if}
      <div class="row">
        <Button type="submit" {busy}>{editing ? t('m.scoreboard.saveRound', 'Save round') : t('m.scoreboard.addRound', 'Add round')}</Button>
        {#if editing}<Button type="button" variant="ghost" onclick={cancelEdit}>{t('m.scoreboard.cancel', 'Cancel')}</Button>{/if}
      </div>
    </form>
    <div class="row" data-edit>
      <ConfirmButton
        label={t('m.scoreboard.finish', 'Finish game')}
        confirmLabel={t('m.scoreboard.finishSure', 'Finish now?')}
        variant="primary"
        disabled={game.rounds.length === 0}
        onconfirm={onfinish}
      />
      <ConfirmButton label={t('m.scoreboard.abandon', 'Abandon')} confirmLabel={t('m.scoreboard.abandonSure', 'Abandon?')} onconfirm={onabandon} />
    </div>
  {/if}
</section>

<style>
  section { display: grid; gap: 0.6em; }
  h3, h4 { margin: 0; }
  small { color: var(--db-muted); font-weight: normal; }
  .totals { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3em; }
  .totals li { display: flex; align-items: center; gap: 0.5em; padding: 0.2em 0.4em; border-radius: var(--db-radius); }
  .totals li[data-leader='true'] { border: 1px solid var(--db-accent); }
  .name { flex: 1; overflow: hidden; text-overflow: ellipsis; }
  .badge { font-size: 0.75em; color: var(--db-accent); }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { padding: 0.25em 0.5em; text-align: right; border-bottom: 1px solid var(--db-border-color); }
  th[scope='col']:not(:first-child) { max-width: 8em; overflow: hidden; text-overflow: ellipsis; }
  tr[data-editing='true'] { background: var(--db-surface-2); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(7em, 1fr)); gap: 0.5em; }
  label { display: flex; flex-direction: column; gap: 0.2em; }
  input { min-height: 2.75em; }
  .row, .actions { display: flex; gap: 0.5em; flex-wrap: wrap; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
