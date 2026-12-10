<script lang="ts">
  import type { DetailProps } from '@dash/contract';
  import { Button } from '@dash/ui';
  import type { Config, Patch, Settings, Snapshot } from '../manifest.js';
  import BoardCard from './BoardCard.svelte';
  import { createOptimistic } from './optimistic.svelte.js';
  import { targetsOf, type Target } from './model.js';

  let { data, level, isOwner, api, t, close }: DetailProps<Snapshot, Settings> = $props();

  type Scene = Pick<Config['presets'][number], 'id' | 'name'>;

  const opt = createOptimistic(() => data);
  const all = $derived(targetsOf(opt.view));
  const canEdit = $derived(level === 'edit' && isOwner);
  const fxOf = (id: string): number => opt.view?.boards.find((b) => b.id === id)?.fx ?? 0;

  let error = $state(false);
  let scenes = $state.raw<Scene[]>([]);
  let scenesFailed = $state(false);
  let sceneTarget = $state('all');

  $effect(() => {
    if (!canEdit) return;
    api
      .get<Scene[]>('/presets')
      .then((list) => (scenes = list))
      .catch(() => {
        scenesFailed = true; // a svelte:boundary does not catch async errors
      });
  });

  async function send(target: Target, patch: Patch): Promise<void> {
    error = false;
    const token = opt.apply(target.boardIds, patch);
    try {
      const res = await api.post<{ ok: string[]; failed: string[] }>('/apply', { target: target.id, patch });
      opt.settle(res.ok, token);
      if (res.failed.length > 0) {
        opt.revert(res.failed, token);
        error = true;
      }
    } catch {
      opt.revert(target.boardIds, token);
      error = true;
    }
  }

  async function applyScene(scene: Scene): Promise<void> {
    error = false;
    try {
      const res = await api.post<{ ok: string[]; failed: string[] }>('/apply', { target: sceneTarget, presetId: scene.id });
      if (res.failed.length > 0) error = true;
    } catch {
      error = true;
    }
  }
</script>

<section class="wl">
  <h2>{t('m.wled.detail', 'Lights')}</h2>

  {#if !data || data.boards.length === 0}
    <p>{canEdit ? t('m.wled.setup', 'Open settings to set up') : t('m.wled.notSetUp', 'Not set up yet')}</p>
  {:else}
    {#if error}<p role="alert">{t('m.wled.failed', 'Could not reach every light.')}</p>{/if}

    {#if canEdit && scenes.length > 0}
      <section class="scenes" aria-label={t('m.wled.scenes', 'Scenes')}>
        <h3>{t('m.wled.scenes', 'Scenes')}</h3>
        <label>
          <span>{t('m.wled.sceneTarget', 'Apply to')}</span>
          <select bind:value={sceneTarget} data-edit>
            <option value="all">{t('m.wled.everything', 'Everything')}</option>
            {#each [...all.groups, ...all.boards] as tg (tg.id)}
              <option value={tg.id}>{tg.name}</option>
            {/each}
          </select>
        </label>
        <ul>
          {#each scenes as s (s.id)}
            <li><Button data-edit onclick={() => void applyScene(s)}><span data-user>{s.name}</span></Button></li>
          {/each}
        </ul>
      </section>
    {:else if canEdit && scenesFailed}
      <p role="alert">{t('m.wled.scenesFailed', 'Could not load the scenes.')}</p>
    {/if}

    {#if all.groups.length > 0}
      <h3>{t('m.wled.groups', 'Groups')}</h3>
      <div class="cards">
        {#each all.groups as g (g.id)}
          <BoardCard target={g} {canEdit} {api} {t} onapply={(tg, p) => void send(tg, p)} />
        {/each}
      </div>
    {/if}
    <h3>{t('m.wled.boards', 'Boards')}</h3>
    <div class="cards">
      {#each all.boards as b (b.id)}
        <BoardCard target={b} fx={fxOf(b.id)} {canEdit} {api} {t} onapply={(tg, p) => void send(tg, p)} />
      {/each}
    </div>
  {/if}

  <Button onclick={() => close()}>{t('m.wled.close', 'Close')}</Button>
</section>

<style>
  .wl { display: grid; gap: 0.75rem; color: var(--db-fg); }
  h2, h3 { margin: 0; font-family: var(--db-font-heading); }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: var(--db-gap, 0.75rem); }
  .scenes { display: grid; gap: 0.5rem; }
  .scenes ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.25rem; }
  select { font: inherit; padding: 0.3rem; border: var(--db-border); border-radius: var(--db-radius); background: var(--db-surface); color: var(--db-fg); }
  select:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 2px; }
  p { margin: 0; }
</style>
