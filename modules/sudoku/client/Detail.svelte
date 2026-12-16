<script lang="ts">
  // Sudoku detail: the daily game. The server owns the givens and checks the result; this component keeps the grid,
  // the notes and a local second counter, and saves them (debounced) with the elapsed time.
  import { onDestroy, untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, Empty, InlineError } from '@dash/ui';
  import { DIFFICULTIES, type Difficulty, type Game, type Snapshot } from '../manifest.js';
  import { conflicts, hasNote, mmss, move, notesOf, place, toggleNote } from './model.js';

  let { data, level, isOwner, api, t, close }: DetailProps<Snapshot> = $props();

  const INDEXES = Array.from({ length: 81 }, (_, k) => k);
  const SAVE_DELAY_MS = 700;
  const KEEPALIVE_SEC = 20;

  let difficulty = $state<Difficulty>('easy');
  let game = $state.raw<Game | undefined>(undefined);
  let values = $state<number[]>([]);
  let pencil = $state<number[]>([]);
  let givens = $state<number[]>([]);
  let elapsed = $state(0);
  let selected = $state(0);
  let pencilMode = $state(false);
  let running = $state(false);
  let solved = $state(false);
  let loadFailed = $state(false);
  let saveFailed = $state(false);
  let wrong = $state<Set<number>>(new Set());
  let checked = $state(false);
  let full = $state(false);
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sinceSave = 0;
  let saving: Promise<void> = Promise.resolve();
  const cells: (HTMLButtonElement | null)[] = [];

  const canPlay = $derived(level === 'edit' && isOwner && !solved && game !== undefined);
  const clash = $derived(conflicts(values));
  const labels = $derived({
    easy: t('m.sudoku.easy', 'Easy'),
    medium: t('m.sudoku.medium', 'Medium'),
    hard: t('m.sudoku.hard', 'Hard'),
  });
  const board = $derived(data?.board[difficulty] ?? []);

  function apply(g: Game): void {
    game = g;
    givens = Array.from(g.givens, Number);
    values = Array.from(g.values, Number);
    pencil = g.pencil.slice();
    elapsed = g.elapsedSec;
    solved = g.solved;
    running = !g.solved && g.elapsedSec > 0;
    wrong = new Set();
    checked = false;
    full = false;
    dirty = false;
  }

  let reloads = $state(0);
  const reload = (): void => {
    reloads += 1;
  };

  // Load the caller's game whenever the difficulty changes; a stale answer is dropped.
  $effect(() => {
    const d = difficulty;
    void reloads;
    untrack(() => void flush());
    let alive = true;
    loadFailed = false;
    game = undefined;
    void api.get<Game>('/game', { difficulty: d }).then(
      (g) => {
        if (alive) apply(g);
      },
      () => {
        if (alive) loadFailed = true;
      },
    );
    return () => {
      alive = false;
    };
  });

  // One second counter while a game is being played and the page is visible.
  $effect(() => {
    if (!running || !canPlay) return;
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      elapsed += 1;
      sinceSave += 1;
      if (sinceSave >= KEEPALIVE_SEC) void flush();
    }, 1000);
    return () => clearInterval(id);
  });

  function send(): Promise<void> {
    const g = game;
    if (!g || g.solved) return Promise.resolve();
    const body = { difficulty: g.difficulty, values: values.join(''), pencil: pencil.slice(), elapsedSec: elapsed };
    dirty = false;
    sinceSave = 0;
    saving = saving.then(async () => {
      try {
        const res = await api.put<Game>('/game', body);
        saveFailed = false;
        if (res.difficulty !== difficulty) return;
        elapsed = Math.max(0, Math.min(elapsed, res.elapsedSec + 10));
        if (res.solved) {
          solved = true;
          running = false;
          game = res;
          values = Array.from(res.values, Number);
          elapsed = res.solvedSec ?? res.elapsedSec;
        } else if (body.values.indexOf('0') < 0) {
          full = true;
        }
      } catch {
        saveFailed = true;
        dirty = true;
      }
    });
    return saving;
  }
  const flush = (): Promise<void> => (dirty || (running && sinceSave > 0) ? send() : saving);
  function later(): void {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(() => void send(), SAVE_DELAY_MS);
  }
  onDestroy(() => {
    clearTimeout(timer);
    if (dirty) void send();
  });

  function enter(digit: number): void {
    if (!canPlay || givens[selected] !== 0) return;
    if (pencilMode && values[selected] === 0) {
      pencil[selected] = toggleNote(pencil[selected] ?? 0, digit);
    } else {
      place(values, pencil, selected, digit);
    }
    afterEdit();
  }
  function erase(): void {
    if (!canPlay || givens[selected] !== 0) return;
    if (values[selected] !== 0) values[selected] = 0;
    else pencil[selected] = 0;
    afterEdit();
  }
  function afterEdit(): void {
    wrong = new Set();
    checked = false;
    full = false;
    running = true;
    later();
  }

  function focusCell(i: number): void {
    selected = i;
    cells[i]?.focus();
  }
  function onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrows: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const dir = arrows[e.key];
    if (dir) {
      e.preventDefault();
      focusCell(move(selected, dir[0], dir[1]));
    } else if (/^[1-9]$/.test(e.key)) {
      e.preventDefault();
      enter(Number(e.key));
    } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
      e.preventDefault();
      erase();
    } else if (e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      pencilMode = !pencilMode;
    }
  }

  let checkBusy = $state(false);
  async function check(): Promise<void> {
    if (!game) return;
    checkBusy = true;
    try {
      await flush();
      const res = await api.post<{ wrong: number[] }>('/check', { difficulty });
      wrong = new Set(res.wrong);
      checked = true;
    } catch {
      saveFailed = true;
    } finally {
      checkBusy = false;
    }
  }

  const cellLabel = (i: number): string => {
    const row = Math.floor(i / 9) + 1;
    const col = (i % 9) + 1;
    const v = values[i] ?? 0;
    if (givens[i] !== 0) return t('m.sudoku.cell.given', 'Row {row}, column {col}, given {value}', { row, col, value: v });
    if (v !== 0) return t('m.sudoku.cell.value', 'Row {row}, column {col}, value {value}', { row, col, value: v });
    const notes = notesOf(pencil[i] ?? 0);
    if (notes.length > 0) return t('m.sudoku.cell.notes', 'Row {row}, column {col}, empty, notes {notes}', { row, col, notes: notes.join(', ') });
    return t('m.sudoku.cell.empty', 'Row {row}, column {col}, empty', { row, col });
  };
</script>

<section class="detail">
  <h2>{t('m.sudoku.detail', 'Daily sudoku')}</h2>
  <p class="meta">
    {t('m.sudoku.day', 'Puzzle of the day (UTC)')}: <span data-value>{data?.date ?? ''}</span>
  </p>

  <div class="tabs" role="group" aria-label={t('m.sudoku.difficulty', 'Difficulty')}>
    {#each DIFFICULTIES as d (d)}
      <button type="button" class="tab" aria-pressed={difficulty === d} onclick={() => (difficulty = d)}>
        {labels[d]}
        {#if data?.mine[d].state === 'solved'}<span aria-hidden="true">✓</span>{/if}
      </button>
    {/each}
  </div>

  {#if loadFailed}
    <InlineError message={t('m.sudoku.loadFailed', 'Could not load the puzzle.')} onretry={() => void reload()} />
  {:else if !game}
    <p>{t('m.sudoku.loading', 'Loading')}</p>
  {:else}
    <p class="timer">
      {t('m.sudoku.time', 'Time')}: <span data-value>{mmss(elapsed)}</span>
      {#if solved}<strong>{t('m.sudoku.solved', 'Solved!')}</strong>{/if}
    </p>

    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="grid" role="group" aria-label={t('m.sudoku.grid', 'Sudoku grid')} onkeydown={onKey}>
      {#each INDEXES as i (i)}
        {@const given = givens[i] !== 0}
        {@const v = values[i] ?? 0}
        <button
          type="button"
          class="cell"
          class:given
          class:sel={selected === i}
          class:clash={clash.has(i)}
          class:wrong={wrong.has(i)}
          class:boxr={i % 9 === 2 || i % 9 === 5}
          class:boxb={Math.floor(i / 9) === 2 || Math.floor(i / 9) === 5}
          tabindex={selected === i ? 0 : -1}
          aria-label={cellLabel(i)}
          bind:this={cells[i]}
          onfocus={() => (selected = i)}
          onclick={() => (selected = i)}
        >
          {#if v !== 0}
            <span data-value>{v}</span>
          {:else if (pencil[i] ?? 0) !== 0}
            <span class="notes" data-value>
              {#each [1, 2, 3, 4, 5, 6, 7, 8, 9] as d (d)}<i>{hasNote(pencil[i] ?? 0, d) ? d : ''}</i>{/each}
            </span>
          {/if}
        </button>
      {/each}
    </div>

    {#if canPlay}
      <div class="pad" data-edit>
        {#each [1, 2, 3, 4, 5, 6, 7, 8, 9] as d (d)}
          <button type="button" class="key" onclick={() => enter(d)}><span data-value>{d}</span></button>
        {/each}
        <button type="button" class="key wide" onclick={erase}>{t('m.sudoku.erase', 'Erase')}</button>
        <button type="button" class="key wide" aria-pressed={pencilMode} onclick={() => (pencilMode = !pencilMode)}>
          {t('m.sudoku.pencil', 'Pencil')}
        </button>
        <Button onclick={() => void check()} busy={checkBusy} data-edit>{t('m.sudoku.check', 'Check')}</Button>
      </div>
      <p class="hint">{t('m.sudoku.keys', 'Arrows move, 1-9 enter, Backspace clears, P toggles pencil.')}</p>
    {/if}

    {#if checked}
      <p role="status">
        {wrong.size === 0 ? t('m.sudoku.allRight', 'No mistakes so far.') : t('m.sudoku.mistakes', 'Some cells are wrong (marked).')}
      </p>
    {/if}
    {#if full && !solved}<p role="status">{t('m.sudoku.notRight', 'The grid is full but not correct yet.')}</p>{/if}
    {#if saveFailed}<InlineError message={t('m.sudoku.saveFailed', 'Could not save your progress.')} onretry={() => void send()} />{/if}
  {/if}

  <h3>{t('m.sudoku.board', 'Today’s fastest')}</h3>
  {#if board.length === 0}
    <Empty text={t('m.sudoku.noSolves', 'Nobody has solved this one yet.')} />
  {:else}
    <ol class="board">
      {#each board as b, n (n)}
        <li class:me={b.mine}><span data-user>{b.name}</span> <span data-value>{mmss(b.seconds)}</span></li>
      {/each}
    </ol>
  {/if}
  <Button onclick={() => close()}>{t('m.sudoku.close', 'Close')}</Button>
</section>

<style>
  .detail { color: var(--db-fg); font-family: var(--db-font-body); display: grid; gap: 0.6rem; }
  h2, h3 { margin: 0; font-family: var(--db-font-heading); }
  .meta, .hint { margin: 0; color: var(--db-muted); font-size: 0.85em; }
  .timer { margin: 0; }
  .tabs { display: flex; gap: 0.4rem; }
  .tab, .key {
    min-height: 2.25rem; padding: 0.3rem 0.8rem; border-radius: var(--db-radius, 6px);
    border: 1px solid var(--db-border-color, #c9ced6); background: var(--db-surface, transparent); color: var(--db-fg); cursor: pointer;
  }
  .tab[aria-pressed='true'], .key[aria-pressed='true'] { background: var(--db-accent); color: var(--db-bg, #fff); }
  .grid { display: grid; grid-template-columns: repeat(9, 1fr); width: min(100%, 28rem); aspect-ratio: 1; border: 2px solid var(--db-fg); }
  .cell {
    position: relative; padding: 0; margin: 0; border: 1px solid var(--db-border-color, #c9ced6); border-radius: 0;
    background: var(--db-surface, transparent); color: var(--db-fg); font: inherit; font-size: clamp(0.9rem, 4vw, 1.4rem); cursor: pointer;
    display: grid; place-items: center; min-width: 0; min-height: 0;
  }
  .cell.boxr { border-right: 2px solid var(--db-fg); }
  .cell.boxb { border-bottom: 2px solid var(--db-fg); }
  .cell.given { font-weight: 700; background: var(--db-surface-2, var(--db-surface, transparent)); }
  .cell:not(.given) { color: var(--db-accent); }
  .cell.sel { outline: 3px solid var(--db-focus, var(--db-accent)); outline-offset: -3px; z-index: 1; }
  .cell.clash { background: color-mix(in srgb, var(--db-crit, #c0392b) 25%, transparent); }
  .cell.wrong { box-shadow: inset 0 0 0 3px var(--db-crit, #c0392b); }
  .notes { display: grid; grid-template-columns: repeat(3, 1fr); width: 100%; height: 100%; font-size: 0.5em; color: var(--db-muted); }
  .notes i { font-style: normal; display: grid; place-items: center; }
  .pad { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); gap: 0.3rem; width: min(100%, 28rem); }
  .key { padding: 0.3rem 0; min-height: 2.75rem; }
  .key.wide { grid-column: span 3; }
  .board { margin: 0; padding-left: 1.4rem; }
  .board .me { font-weight: 700; }
  @media (pointer: coarse) { .tab, .key { min-height: 44px; min-width: 44px; } }
  @media (prefers-reduced-motion: no-preference) { .cell { transition: background 120ms; } }
</style>
