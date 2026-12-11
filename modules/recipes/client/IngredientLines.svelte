<script lang="ts">
  // Live read-back of the ingredient lines typed in the editor (qty · unit · name), each correctable.
  import type { Translate } from '@dash/contract';
  import type { Unit } from '@dash/module-kit/food';
  import { splitText, type LineFields } from './store.svelte.js';

  type Props = { lines: LineFields[]; t: Translate; locale: string; onedit: (raw: string, patch: Partial<LineFields>) => void };
  let { lines, t, locale, onedit }: Props = $props();

  const UNITS: Unit[] = ['g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'piece', 'pinch', 'can', 'clove', 'bunch'];
  const num = (s: string): number | null => (s.trim() === '' || Number.isNaN(Number(s.replace(',', '.'))) ? null : Number(s.replace(',', '.')));
</script>

{#if lines.length > 0}
  <ol class="parsed" aria-label={t('module.recipes.parsed', 'How the lines are read')}>
    {#each lines as line (line.raw)}
      <li>
        <span data-split data-user>{splitText(line, locale)}</span>
        <details>
          <summary>{t('module.recipes.correct', 'Correct')}</summary>
          <span class="fix">
            <input type="text" inputmode="decimal" aria-label={t('module.recipes.qty', 'Quantity')} value={line.qty ?? ''} onchange={(e) => { const q = num(e.currentTarget.value); onedit(line.raw, { qty: q, qtyMax: q !== null && line.qtyMax !== null && line.qtyMax > q ? line.qtyMax : null }); }} />
            <select aria-label={t('module.recipes.unit', 'Unit')} value={line.unit ?? ''} onchange={(e) => onedit(line.raw, { unit: (e.currentTarget.value || null) as Unit | null })}>
              <option value="">{t('module.recipes.noUnit', 'no unit')}</option>
              {#each UNITS as u (u)}<option value={u}>{u}</option>{/each}
            </select>
            <input type="text" aria-label={t('module.recipes.name', 'Name')} value={line.name} onchange={(e) => onedit(line.raw, { name: e.currentTarget.value.trim() || line.name })} />
          </span>
        </details>
      </li>
    {/each}
  </ol>
{/if}

<style>
  .parsed { margin: 0.4rem 0 0; padding-inline-start: 1.4rem; color: var(--db-muted, #4a5260); font-size: 0.9em; }
  summary { cursor: pointer; min-height: 44px; display: inline-flex; align-items: center; }
  .fix { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  input, select { font: inherit; min-height: 44px; padding: 0.2rem 0.5rem; border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface, #fff); color: var(--db-fg, #15181d); max-width: 12rem; }
  input:focus-visible, select:focus-visible, summary:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
</style>
