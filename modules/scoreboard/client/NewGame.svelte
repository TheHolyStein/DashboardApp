<script lang="ts">
  // Start a game: name (recent names offered), scoring rule, household members and guests (2 to 12 players).
  import { Button } from '@dash/ui';
  import type { Translate } from '@dash/contract';
  import { MAX_PLAYERS, MIN_PLAYERS, type HouseholdUser, type Rule } from '../manifest.js';

  type Props = {
    users: HouseholdUser[];
    recentNames: string[];
    busy: boolean;
    t: Translate;
    onstart: (game: { name: string; rule: Rule; players: Array<{ userId: string } | { name: string }> }) => void;
  };
  let { users, recentNames, busy, t, onstart }: Props = $props();

  let name = $state('');
  let rule = $state<Rule>('high');
  let picked = $state<string[]>([]);
  let guests = $state<string[]>([]);
  let guest = $state('');

  const count = $derived(picked.length + guests.length);
  const ok = $derived(name.trim() !== '' && count >= MIN_PLAYERS && count <= MAX_PLAYERS);

  function addGuest(): void {
    const g = guest.trim();
    if (g === '' || count >= MAX_PLAYERS) return;
    if (!guests.some((x) => x.toLowerCase() === g.toLowerCase())) guests = [...guests, g];
    guest = '';
  }
  function toggle(id: string, on: boolean): void {
    picked = on ? [...picked, id] : picked.filter((x) => x !== id);
  }
</script>

<form
  data-edit
  onsubmit={(e) => {
    e.preventDefault();
    if (ok) onstart({ name: name.trim(), rule, players: [...picked.map((userId) => ({ userId })), ...guests.map((g) => ({ name: g }))] });
  }}
>
  <h3>{t('m.scoreboard.newGame', 'Start a game')}</h3>
  <label>
    {t('m.scoreboard.gameName', 'Game')}
    <input bind:value={name} maxlength="60" list="scoreboard-names" required />
  </label>
  <datalist id="scoreboard-names">
    {#each recentNames as n (n)}<option value={n}></option>{/each}
  </datalist>
  <label>
    {t('m.scoreboard.rule', 'Winner')}
    <select bind:value={rule}>
      <option value="high">{t('m.scoreboard.ruleHigh', 'Highest score wins')}</option>
      <option value="low">{t('m.scoreboard.ruleLow', 'Lowest score wins')}</option>
    </select>
  </label>
  <fieldset>
    <legend>{t('m.scoreboard.players', 'Players')}</legend>
    {#each users as u (u.id)}
      <label class="check">
        <input type="checkbox" checked={picked.includes(u.id)} onchange={(e) => toggle(u.id, e.currentTarget.checked)} />
        <span data-user>{u.name}</span>
      </label>
    {/each}
    <ul>
      {#each guests as g (g)}
        <li>
          <span data-user>{g}</span>
          <Button type="button" size="sm" variant="ghost" aria-label={t('m.scoreboard.removeGuest', 'Remove guest')} onclick={() => (guests = guests.filter((x) => x !== g))}>×</Button>
        </li>
      {/each}
    </ul>
    <div class="row">
      <label>
        {t('m.scoreboard.guest', 'Guest name')}
        <input
          bind:value={guest}
          maxlength="24"
          onkeydown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addGuest();
            }
          }}
        />
      </label>
      <Button type="button" onclick={addGuest}>{t('m.scoreboard.addGuest', 'Add guest')}</Button>
    </div>
    <p class="hint"><span data-value>{count}</span> / <span data-value>{MAX_PLAYERS}</span> {t('m.scoreboard.playersCount', 'players (at least 2)')}</p>
  </fieldset>
  <Button type="submit" {busy} disabled={!ok}>{t('m.scoreboard.start', 'Start game')}</Button>
</form>

<style>
  form { display: grid; gap: 0.6em; }
  h3 { margin: 0; }
  label { display: flex; flex-direction: column; gap: 0.2em; }
  .check { flex-direction: row; align-items: center; gap: 0.5em; min-height: 2.75em; }
  fieldset { border: 1px solid var(--db-border-color); border-radius: var(--db-radius); display: grid; gap: 0.3em; }
  .row { display: flex; gap: 0.5em; align-items: end; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.4em; }
  li { display: inline-flex; align-items: center; gap: 0.2em; }
  .hint { margin: 0; color: var(--db-muted); font-size: 0.85em; }
</style>
