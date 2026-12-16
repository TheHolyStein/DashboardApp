<script lang="ts">
  // Scoreboard detail: start a game, enter scores, history, all-time stats and tally counters. Everything comes from the
  // `/state` route (shared household data); a newer pushed snapshot triggers a reload. Edit controls are level `edit` only.
  import { onMount, untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, formatDateTime, serial } from '@dash/ui';
  import type { Rule, Settings, Snapshot, State } from '../manifest.js';
  import ActiveGame from './ActiveGame.svelte';
  import NewGame from './NewGame.svelte';

  let { data: pushed, level, api, t, locale, timeZone }: DetailProps<Snapshot, Settings> = $props();

  const canEdit = $derived(level === 'edit');
  const number = $derived(new Intl.NumberFormat(locale));
  const day = (iso: string): string => formatDateTime(iso, { locale, timeZone, style: 'date' });

  let board = $state.raw<State | null>(null);
  let failed = $state(false);
  let busy = $state(false);
  let tallyName = $state('');

  const load = async (): Promise<void> => {
    try {
      board = await api.get<State>('/state');
      failed = false;
    } catch {
      failed = true;
    }
  };

  onMount(() => void load());

  // A changed snapshot means someone else changed something: reload (the first run is the initial value).
  let seen: string | undefined;
  $effect(() => {
    const text = JSON.stringify(pushed ?? null);
    untrack(() => {
      if (seen !== undefined && seen !== text && board) void load();
      seen = text;
    });
  });

  let lastCall: (() => Promise<State | undefined>) | null = null;
  const change = serial(async (call: () => Promise<State | undefined>): Promise<boolean> => {
    lastCall = call;
    busy = true;
    try {
      const next = await call();
      if (next === undefined) await load(); // a 204 answer carries no state
      else {
        board = next;
        failed = false;
      }
      return true;
    } catch {
      failed = true;
      return false;
    } finally {
      busy = false;
    }
  });
  const retry = async (): Promise<void> => {
    if (lastCall) await change(lastCall);
    else await load();
  };

  const gid = (): string => board?.active?.id ?? '';
  const start = (g: { name: string; rule: Rule; players: Array<{ userId: string } | { name: string }> }): void =>
    void change(() => api.post<State>('/games', g));
  const addRound = (scores: Record<string, number>): Promise<boolean> => change(() => api.post<State>(`/games/${gid()}/rounds`, { scores }));
  const editRound = (id: string, scores: Record<string, number>): Promise<boolean> => change(() => api.put<State>(`/games/${gid()}/rounds/${id}`, { scores }));
  const delRound = (id: string): void => void change(() => api.delete<State | undefined>(`/games/${gid()}/rounds/${id}`));
  const finish = (): void => void change(() => api.post<State>(`/games/${gid()}/finish`));
  const abandon = (): void => void change(() => api.post<State>(`/games/${gid()}/abandon`));
  const addTally = (): void => {
    const name = tallyName.trim();
    if (name === '') return;
    tallyName = '';
    void change(() => api.post<State>('/tallies', { name }));
  };
  const adjust = (id: string, delta: 1 | -1): void => void change(() => api.post<State>(`/tallies/${id}/adjust`, { delta }));
  const resetTally = (id: string): void => void change(() => api.post<State>(`/tallies/${id}/reset`));
  const delTally = (id: string): void => void change(() => api.delete<State | undefined>(`/tallies/${id}`));
</script>

<section>
  <h2>{t('m.scoreboard.detail', 'Scoreboard')}</h2>
  {#if failed}<InlineError message={t('m.scoreboard.failed', 'Could not load or save.')} onretry={retry} />{/if}

  {#if !board}
    {#if !failed}<p>{t('m.scoreboard.loading', 'Loading')}</p>{/if}
  {:else}
    {#if board.active}
      <ActiveGame
        game={board.active}
        {canEdit}
        {busy}
        {t}
        {locale}
        onround={addRound}
        onedit={editRound}
        ondelete={delRound}
        onfinish={finish}
        onabandon={abandon}
      />
    {:else if canEdit}
      <NewGame users={board.users} recentNames={board.recentNames} {busy} {t} onstart={start} />
    {:else}
      <Empty text={t('m.scoreboard.noGame', 'No game running')} />
    {/if}

    <h3>{t('m.scoreboard.history', 'History')}</h3>
    {#if board.history.length === 0}
      <Empty text={t('m.scoreboard.noHistory', 'No finished games yet')} />
    {:else}
      <ul>
        {#each board.history as g (g.id)}
          <li>
            <span data-user>{g.name}</span>
            <span data-value>{day(g.finishedAt ?? g.createdAt)}</span>
            {#if g.status === 'abandoned'}
              <span>{t('m.scoreboard.abandoned', 'Abandoned')}</span>
            {:else}
              <span>
                {t('m.scoreboard.winner', 'Winner')}:
                <strong data-user>{g.players.filter((p) => g.winners.includes(p.key)).map((p) => p.name).join(', ')}</strong>
                <span data-value>{number.format(Math.max(...g.winners.map((k) => g.totals[k] ?? 0)))}</span>
              </span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    <h3>{t('m.scoreboard.stats', 'Statistics')}</h3>
    {#if board.stats.overall.length === 0}
      <Empty text={t('m.scoreboard.noStats', 'Finish a game to see statistics')} />
    {:else}
      <table>
        <caption>{t('m.scoreboard.overall', 'All games')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('m.scoreboard.player', 'Player')}</th>
            <th scope="col">{t('m.scoreboard.wins', 'Wins')}</th>
            <th scope="col">{t('m.scoreboard.played', 'Played')}</th>
          </tr>
        </thead>
        <tbody>
          {#each board.stats.overall as p (p.key)}
            <tr>
              <th scope="row" data-user>{p.name}</th>
              <td data-value>{number.format(p.wins)}</td>
              <td data-value>{number.format(p.played)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#each board.stats.perGame as g (g.name)}
        <table>
          <caption><span data-user>{g.name}</span> (<span data-value>{number.format(g.played)}</span>)</caption>
          <tbody>
            {#each g.players as p (p.key)}
              <tr>
                <th scope="row" data-user>{p.name}</th>
                <td data-value>{number.format(p.wins)} / {number.format(p.played)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/each}
    {/if}

    <h3>{t('m.scoreboard.tallies', 'Tally counters')}</h3>
    {#if board.tallies.length === 0}
      <Empty text={t('m.scoreboard.noTallies', 'No counters yet')} />
    {:else}
      <ul>
        {#each board.tallies as c (c.id)}
          <li>
            <span data-user>{c.name}</span>
            <strong data-value>{number.format(c.count)}</strong>
            {#if canEdit}
              <span class="actions" data-edit>
                <Button size="icon" type="button" aria-label={t('m.scoreboard.minus', 'Subtract one')} onclick={() => adjust(c.id, -1)}>−</Button>
                <Button size="icon" type="button" aria-label={t('m.scoreboard.plus', 'Add one')} onclick={() => adjust(c.id, 1)}>+</Button>
                <ConfirmButton size="sm" label={t('m.scoreboard.reset', 'Reset')} confirmLabel={t('m.scoreboard.resetSure', 'Reset?')} ariaLabel={t('m.scoreboard.resetCounter', 'Reset counter')} onconfirm={() => resetTally(c.id)} />
                <ConfirmButton size="sm" label={t('m.scoreboard.delete', 'Delete')} confirmLabel={t('m.scoreboard.deleteSure', 'Delete?')} ariaLabel={t('m.scoreboard.deleteCounter', 'Delete counter')} onconfirm={() => delTally(c.id)} />
              </span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if canEdit}
      <form
        data-edit
        onsubmit={(e) => {
          e.preventDefault();
          addTally();
        }}
      >
        <label>
          {t('m.scoreboard.counterName', 'Counter name')}
          <input bind:value={tallyName} maxlength="40" />
        </label>
        <Button type="submit">{t('m.scoreboard.addCounter', 'Add counter')}</Button>
      </form>
    {/if}
  {/if}
</section>

<style>
  section { display: grid; gap: 0.6em; color: var(--db-fg); }
  h2, h3 { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3em; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25em 0.75em; }
  table { border-collapse: collapse; }
  caption { text-align: left; font-weight: 600; }
  th, td { padding: 0.2em 0.6em; text-align: left; }
  .actions { display: flex; gap: 0.4em; flex-wrap: wrap; }
  form { display: flex; gap: 0.5em; align-items: end; }
  label { display: flex; flex-direction: column; gap: 0.2em; }
</style>
