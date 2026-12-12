<script lang="ts">
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Button, InlineError } from '@dash/ui';

  // Admin help for adding boards: ask the network helper which WLED boards answer on the LAN.
  // The addresses themselves are entered in the module's configuration (Settings > Modules).
  let { api, t }: { api: ModuleApi; t: Translate } = $props();

  type Found = { name: string; ip: string };
  let busy = $state(false);
  let found = $state.raw<Found[] | null>(null);
  let unavailable = $state(false);
  let error = $state('');

  async function search(): Promise<void> {
    busy = true;
    error = '';
    try {
      const res = await api.post<{ hosts: Found[]; unavailable: boolean }>('/discover');
      found = res.hosts;
      unavailable = res.unavailable;
    } catch {
      found = null;
      error = t('m.wled.discoverFailed', 'Only an admin can search for boards.');
    } finally {
      busy = false;
    }
  }
</script>

<section class="admin">
  <h3>{t('m.wled.addBoards', 'Add boards')}</h3>
  <p>{t('m.wled.addHelp', 'Boards, groups and scenes are set up in the module configuration under Settings, Modules. Enter each board by its address.')}</p>
  <Button {busy} onclick={() => void search()}>{t('m.wled.discover', 'Search the network')}</Button>
  {#if error}<InlineError message={error} onretry={search} />{/if}
  {#if unavailable}
    <p role="status">{t('m.wled.noScanner', 'The network scanner is not available here. Enter the address by hand.')}</p>
  {:else if found && found.length === 0}
    <p role="status">{t('m.wled.noneFound', 'No boards answered.')}</p>
  {:else if found}
    <ul>
      {#each found as f (f.ip)}
        <li><span data-user>{f.name}</span> <span data-value>{f.ip}</span></li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .admin { display: grid; gap: 0.5rem; }
  h3 { margin: 0; }
  p { margin: 0; color: var(--db-muted); }
  ul { margin: 0; padding-inline-start: 1.2rem; }
</style>
