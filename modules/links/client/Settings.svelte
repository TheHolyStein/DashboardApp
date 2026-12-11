<script lang="ts">
  // Instance settings: an ordered list of links. Rows move with Up and Down buttons (keyboard reachable, no drag).
  import type { SettingsProps } from '@dash/contract';
  import { Button } from '@dash/ui';
  import { MAX_LINKS, isAllowedUrl, isIconValue, type Link, type Settings } from '../manifest.js';

  let { value, onChange, t }: SettingsProps<Settings> = $props();

  const links = $derived<Link[]>(value?.links ?? []);
  const layout = $derived<Settings['layout']>(value?.layout ?? 'grid');

  function emit(next: Link[], nextLayout: Settings['layout'] = layout): void {
    onChange({ links: next, layout: nextLayout });
  }

  function update(i: number, patch: Partial<Link>): void {
    emit(links.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  function remove(i: number): void {
    emit(links.filter((_, j) => j !== i));
  }

  function move(i: number, delta: -1 | 1): void {
    const j = i + delta;
    if (j < 0 || j >= links.length) return;
    const next = [...links];
    const [item] = next.splice(i, 1);
    if (!item) return;
    next.splice(j, 0, item);
    emit(next);
  }

  function add(): void {
    if (links.length >= MAX_LINKS) return;
    emit([...links, { label: '', url: '', icon: '', newTab: false }]);
  }
</script>

<div class="links-settings">
  <label>
    {t('m.links.layout', 'Layout')}
    <select data-edit value={layout} onchange={(e) => emit(links, e.currentTarget.value === 'list' ? 'list' : 'grid')}>
      <option value="grid">{t('m.links.grid', 'Grid')}</option>
      <option value="list">{t('m.links.list', 'List')}</option>
    </select>
  </label>

  {#if links.length === 0}
    <p>{t('m.links.empty', 'No links yet. Add the first one below.')}</p>
  {/if}

  <ol class="rows">
    {#each links as link, i (i)}
      <li class="row">
        <div class="fields">
          <label>
            {t('m.links.labelField', 'Label')}
            <input data-edit value={link.label} maxlength="80" oninput={(e) => update(i, { label: e.currentTarget.value })} />
          </label>
          <label>
            {t('m.links.urlField', 'Address')}
            <input
              data-edit
              value={link.url}
              maxlength="2048"
              inputmode="url"
              autocomplete="off"
              aria-invalid={isAllowedUrl(link.url) ? undefined : 'true'}
              oninput={(e) => update(i, { url: e.currentTarget.value })}
            />
          </label>
          {#if !isAllowedUrl(link.url)}
            <p class="problem" role="alert">
              {t('m.links.badUrl', 'Use an https:// or http:// address, or a page path that starts with a single /.')}
            </p>
          {/if}
          <label>
            {t('m.links.iconField', 'Icon')}
            <input
              data-edit
              value={link.icon}
              maxlength="16"
              autocomplete="off"
              aria-invalid={isIconValue(link.icon) ? undefined : 'true'}
              oninput={(e) => update(i, { icon: e.currentTarget.value })}
            />
          </label>
          {#if !isIconValue(link.icon)}
            <p class="problem" role="alert">
              {t('m.links.badIcon', 'Use a theme icon name or a single emoji.')}
            </p>
          {/if}
          <label class="check">
            <input data-edit type="checkbox" checked={link.newTab} onchange={(e) => update(i, { newTab: e.currentTarget.checked })} />
            {t('m.links.newTab', 'Open in a new tab')}
          </label>
        </div>
        <div class="order">
          <Button data-edit disabled={i === 0} onclick={() => move(i, -1)}>{t('m.links.moveUp', 'Up')}</Button>
          <Button data-edit disabled={i === links.length - 1} onclick={() => move(i, 1)}>{t('m.links.moveDown', 'Down')}</Button>
          <Button data-edit onclick={() => remove(i)}>{t('m.links.remove', 'Remove')}</Button>
        </div>
      </li>
    {/each}
  </ol>

  <div>
    <Button data-edit disabled={links.length >= MAX_LINKS} onclick={add}>{t('m.links.add', 'Add link')}</Button>
  </div>
</div>

<style>
  .links-settings {
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg, inherit);
  }
  p {
    margin: 0;
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }
  .row {
    display: grid;
    gap: 0.5rem;
    padding: 0.5rem;
    border: var(--db-border, 1px solid #c9ced6);
    border-radius: var(--db-radius, 8px);
  }
  .fields {
    display: grid;
    gap: 0.5rem;
  }
  label {
    display: grid;
    gap: 0.25rem;
  }
  label.check {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  input,
  select {
    font: inherit;
    padding: 0.4rem 0.6rem;
    border-radius: var(--db-radius, 8px);
    border: var(--db-border, 1px solid #c9ced6);
    color: inherit;
    background: transparent;
  }
  input:focus-visible,
  select:focus-visible {
    outline: 2px solid var(--db-focus, #1d4ed8);
    outline-offset: 2px;
  }
  input[aria-invalid='true'] {
    border-color: var(--db-crit, #b91c1c);
  }
  .problem {
    color: var(--db-fg, inherit);
    font-size: 0.9em;
  }
  .order {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
</style>
