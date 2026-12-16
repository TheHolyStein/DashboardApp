<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import type { Snapshot } from '../server/types.js';
  import { progress } from '../server/logic.js';

  let { data, stale, level, isOwner, t, locale, api }: TileProps<Snapshot> = $props();

  const nf = $derived(new Intl.NumberFormat(locale));
  const runs = $derived((data?.runs ?? []).map((r) => ({ run: r, p: progress(r.items) })));
  let failed = $state(false);

  async function start(id: string): Promise<void> {
    failed = false;
    try {
      await api.post(`/templates/${id}/start`);
    } catch {
      failed = true;
    }
  }
</script>

<section class:stale>
  <h3>{t('m.checklists.title', 'Checklists')}</h3>
  {#if !data}
    <p>{t('m.checklists.loading', 'Loading')}</p>
  {:else if runs.length > 0}
    <ul>
      {#each runs.slice(0, 4) as { run, p } (run.id)}
        <li>
          <span class="name" data-user>{run.name}</span>
          <span class="count" data-value>{nf.format(p.done)}/{nf.format(p.total)}</span>
          <progress max={p.total || 1} value={p.done} aria-label={run.name}></progress>
        </li>
      {/each}
    </ul>
  {:else if data.templates.length > 0}
    <p class="muted">{t('m.checklists.noRun', 'No checklist running.')}</p>
    {#if level === 'edit' && isOwner}
      <div class="launch" data-edit>
        {#each data.templates.slice(0, 4) as tpl (tpl.id)}
          <button type="button" onclick={() => void start(tpl.id)}><span data-user>{tpl.name}</span></button>
        {/each}
      </div>
    {/if}
  {:else}
    <p class="muted">{t('m.checklists.noTemplates', 'No templates yet. Open to create one.')}</p>
  {/if}
  {#if failed}<p role="alert">{t('m.checklists.failed', 'Could not save.')}</p>{/if}
</section>

<style>
  h3, p, ul { margin: 0; }
  ul { list-style: none; padding: 0; display: grid; gap: 0.4rem; }
  li { display: grid; grid-template-columns: 1fr auto; gap: 0.1rem 0.5rem; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count { color: var(--db-muted, #4a5260); font-variant-numeric: tabular-nums; }
  progress { grid-column: 1 / -1; width: 100%; height: 0.5rem; accent-color: var(--db-accent); }
  .muted { color: var(--db-muted, #4a5260); }
  .launch { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.4rem; }
  .launch button { min-height: 44px; padding: 0 0.8rem; font: inherit; cursor: pointer; color: var(--db-fg, #15181d); background: var(--db-surface, transparent); border: 1px solid var(--db-border-color, currentColor); border-radius: var(--db-radius, 6px); }
  .launch button:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
</style>
