<script lang="ts">
  import { useT } from './context.js';
  import { validateCustomRange, type RangePreset } from './range.js';

  type Props = {
    value: RangePreset;
    custom?: { from: string; to: string } | undefined;
    onchange: (preset: RangePreset, custom?: { from: string; to: string }) => void;
  };
  let { value, custom, onchange }: Props = $props();
  const t = useT();
  const errId = `range-err-${Math.random().toString(36).slice(2, 8)}`;

  const presets = $derived<{ id: RangePreset; label: string }[]>([
    { id: 'today', label: t('ui.range.today', 'Today') },
    { id: 'thisWeek', label: t('ui.range.thisWeek', 'This week') },
    { id: 'nextWeek', label: t('ui.range.nextWeek', 'Next week') },
    { id: 'thisMonth', label: t('ui.range.thisMonth', 'This month') },
    { id: 'custom', label: t('ui.range.custom', 'Custom') },
  ]);

  function pick(id: RangePreset): void {
    onchange(id, id === 'custom' ? custom : undefined);
  }
  // What the user is typing; `custom` (the caller's last valid range) wins whenever it changes.
  let draft = $derived<{ from: string; to: string } | undefined>(custom ? { ...custom } : undefined);
  const shown = $derived(draft ?? custom);
  const invalid = $derived(value === 'custom' && !!draft && !validateCustomRange(draft));
  function setDate(which: 'from' | 'to', v: string): void {
    const base = shown ?? { from: v, to: v };
    const next = { ...base, [which]: v };
    draft = next;
    if (validateCustomRange(next)) onchange('custom', next);
  }
</script>

<div class="range" role="group" aria-label={t('ui.range.label', 'Date range')}>
  {#each presets as p (p.id)}
    <button type="button" class="preset" class:on={value === p.id} aria-pressed={value === p.id} onclick={() => pick(p.id)}>{p.label}</button>
  {/each}
  {#if value === 'custom'}
    <input type="date" data-from aria-label={t('ui.range.from', 'From')} value={shown?.from ?? ''} aria-invalid={invalid || undefined} aria-describedby={invalid ? errId : undefined} oninput={(e) => setDate('from', e.currentTarget.value)} />
    <input type="date" data-to aria-label={t('ui.range.to', 'To')} value={shown?.to ?? ''} aria-invalid={invalid || undefined} aria-describedby={invalid ? errId : undefined} oninput={(e) => setDate('to', e.currentTarget.value)} />
    {#if invalid}<span class="err" id={errId} role="alert">{t('ui.range.invalid', 'End must be on or after start')}</span>{/if}
  {/if}
</div>

<style>
  .range { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
  .preset, input {
    font: inherit; padding: 0.35rem 0.8rem; border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid #c9ced6);
    background: transparent; color: var(--db-fg, #15181d); cursor: pointer;
  }
  input { background: var(--db-surface, #fff); cursor: text; }
  .err { color: var(--db-fg); border-left: 3px solid var(--db-warn); padding-left: 0.4rem; font-size: 0.875rem; }
  .preset.on { background: var(--db-surface-2, #eef0f4); border: 2px solid var(--db-accent); font-weight: 600; }
  .preset:focus-visible, input:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  @media (pointer: coarse), (max-width: 600px) { .preset, input { min-height: 44px; } }
</style>
